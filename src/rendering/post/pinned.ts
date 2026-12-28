import { useQualityStore } from '../../stores/qualityStore'
import { QUALITY } from '../quality'
import { postDisabled } from './settings'

/** The page was opened with `?post=off`. */
export const POST_DISABLED = typeof window !== 'undefined' && postDisabled(window.location.search)

/** The tier draws ambient occlusion: a view may want to put something in the depth buffer for it. */
export const useOcclusion = (): boolean => useQualityStore((s) => !POST_DISABLED && QUALITY[s.quality].aoSamples > 0)
