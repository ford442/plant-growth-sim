/**
 * Clusters of a plant: contiguous runs of segment ids (with the leaves that hang off them)
 * that are culled and level-of-detailed together. Pure, no three.js.
 *
 * Segment ids run depth first along the L-system string, so the subtree of segment `i` is
 * exactly the range `[i, i + size(i))`. The plant is cut into the largest subtrees that fit
 * in {@link CLUSTER_SEGMENTS}; the trunk pieces left between them, and subtrees smaller than
 * a cluster, are joined with their neighbours along the string. A cluster is therefore a
 * bough or a few neighbouring twigs, and copying one is a copy of a slice.
 */
export const CLUSTER_SEGMENTS = 160

export interface PlantClusters {
  count: number
  /** Cluster `c` holds segments `[segmentStart[c], segmentStart[c + 1])`; one more entry than clusters. */
  segmentStart: Int32Array
  /** …and leaves `[leafStart[c], leafStart[c + 1])`. */
  leafStart: Int32Array
}

export function buildClusters(
  segmentParent: Int32Array,
  leafSegment: Int32Array,
  maxSegments = CLUSTER_SEGMENTS,
): PlantClusters {
  const n = segmentParent.length
  const size = new Int32Array(n).fill(1)
  for (let i = n - 1; i > 0; i--) if (segmentParent[i] >= 0) size[segmentParent[i]] += size[i]

  const starts = [0]
  let i = 0
  while (i < n) {
    // a subtree that fits is taken whole, a bigger one only gives up its first segment
    const piece = size[i] <= maxSegments ? size[i] : 1
    if (i + piece - starts[starts.length - 1] > maxSegments) starts.push(i)
    i += piece
  }
  starts.push(n)

  const count = starts.length - 1
  const leafStart = new Int32Array(count + 1)
  let leaf = 0
  for (let c = 0; c < count; c++) {
    while (leaf < leafSegment.length && leafSegment[leaf] < starts[c]) leaf++
    leafStart[c] = leaf
  }
  leafStart[count] = leafSegment.length
  return { count, segmentStart: Int32Array.from(starts), leafStart }
}
