# Plant architecture: forms grown from buds

How a plant gets its shape, and how the six species get their own (issue #102). The sunflower is
grown this way now; the other five still come from the L-systems in `src/simulation/LSystem.ts`
until stage 2. The rules an edit must keep are in `src/simulation/AGENTS.md`; this is the why.

## 1. What was wrong

An L-system here is one rewriting rule per species, and the rules were near copies of each other.
`X → F[+X]F[-X]+X` forks at every step, so the sunflower was a brown tree of 4 118 twigs and 2 187
leaves. A real one is one green stem with about thirty large leaves and a head on top. Three more
things follow from the same design:

- the string has no place for a seed, so every oak was the same oak with other leaf sizes;
- `F → FF` doubles every internode each step, so the plant is 1 to 120 units tall and has to be
  normalised, and its leaves rescaled, before it can be drawn;
- nothing that happens to a plant can reach its shape, because the shape is a constant.

## 2. The choice: a graph of buds and metamers

A plant is built out of **metamers**: an internode, the node at its end, the leaf there, and the
bud in the axil of that leaf. Axes are rows of metamers laid down by a tip, and a bud that breaks
starts another axis. That is how botanists describe plant form (Barthélémy & Caraglio 2007), and
it is what the builder computes:

```ts
growArchitecture(form: SpeciesForm, seed: number, stage: number): GrownArchitecture
```

Pure, and in closed form: a metamer knows the stage it was laid down at, so its size, angle and
leaf at any stage follow from its age. Nothing is replayed.

**Why not a stochastic, parametric L-system?** It could draw the same plants. Three things decided it:

1. **Names.** Growing without pops, keeping a leaf's autumn colour, pruning a branch (#104) and
   crossing two plants (#105) all need to say *this* bud, at any stage. In the graph a bud's name is
   its lineage (which node of which axis), fixed for life. In a string it has to be recovered by
   tracing symbols back through every rewrite, which is most of `LSystemMorph.ts`.
2. **Chance.** A draw is a hash of `(seed, bud)`, so losing one branch leaves the others alone.
   Productions drawn from a running generator would reshuffle everything after the lost one.
3. **Data.** "Thirty nodes, 137.5° apart, leaves largest in the middle" is a table that can be read
   against a photograph. The same facts in productions are spread over symbols and parameters.

What it gives up is the L-system as a teaching device. The glossary keeps the term while any species
uses one.

## 3. A form is data

`SpeciesForm` (`src/simulation/architecture/form.ts`) says what is true of the species; the builder
has no species names in it. For the sunflower that is one axis: how many nodes, how many of them
have a pair of leaves, the angle from one leaf to the next, when each node appears, how long it
takes to grow up, and three-point profiles along the stem for internode and leaf size.

![The sunflower at day 20, 45, 100 and 150: a forked brown tree from the L-system above, one green stem with a head from its form below](../media/architecture-sunflower.jpg)

82 segments and 29 leaves full grown, where the L-system had 4 118 and 2 187. Above, before; below,
the same plants on the same days.

How the others fit, each adding only the fields it needs in stage 2:

| Species | Axes | What it adds to the data |
| --- | --- | --- |
| Sunflower | One; every axillary bud stays asleep | nothing |
| Oak | A leader, then boughs as strong as it | which buds break and how much later, branch angle, nodes crowded at the end of each year's shoot (the leaf clusters) |
| Rose | Canes from buds at the base | breaking from the lowest nodes, tropism (a cane arches under its own weight), several blades on one petiole |
| Fern | A stem of almost no length | fronds: axes of fixed length that carry pinnae, coiled when young |
| Bamboo | Culms from a rhizome | an axis along the ground, and girth fixed at birth instead of from the pipe model |
| Ivy | Runners | an axis held to the ground, and a support to climb (stage 4) |

Culms and canes still share one base: they are lateral axes of a short rhizome or stock that is
drawn, so there is one segment without a parent, as today.

## 4. What the rest of the app reads does not change

Drawing, levels of detail, water flow, shadows, autumn colour and the GLB read the same things as
before, so they need no second path:

- `Segment[]`, parents before children, depth first, so a subtree is a contiguous range of ids; a
  segment starts exactly where its parent ends;
- widths from the pipe model. A leaf counts by its area, because a sunflower's leaves differ
  tenfold, and the head counts as several;
- `LSystemMorph` between two whole stages: `t = 1` of one is `t = 0` of the next. Segments and
  leaves of the two stages are paired by name. A metamer that is new starts folded up at the node it
  grows from;
- a leaf's `leafKey`, whose top bits still say when it was born.

The development clock, `iterationCeiling` and `advanceDevelopment` keep their meaning. Height,
biomass and water never read the shape, so **a plant with no neighbours grows exactly as before**
(`src/simulation/architecture/alone.test.ts`).

A form has no segment cap. An L-system had to be stopped at an iteration because its size explodes;
a form's size is written in its data, and a test holds each to its budget (the sunflower: 200).

## 5. Form feeds back through shade

`src/simulation/ecosystem/canopy.ts` puts each plant's leaves into the light grid. For a species
with a form it now uses the blades that are drawn, large ones counting for more, at the stage the
plant is at. No breadth factor is involved. So gardens turn out differently from stage 1 on, and
the twenty-year golden is recorded again with each stage; what must hold is that a garden still
ends mixed.

In stage 1 the seed changes leaf sizes only, never where a leaf is, so one crown can still serve
every plant of a species.

## 6. Stages

One pull request each.

1. **The builder, for the sunflower** (this note). `src/simulation/architecture/species.ts` picks
   the builder for a species and is the only place that knows there are two.
2. **The other five species.** Then the L-systems, `CROWN_BREADTH`, `foliageScale` and the picker
   go, and the types the rest of the app reads move out of `LSystem.ts`.
3. **Variation from the seed.** Which buds break, angles, lengths. Crowns become one per plant: at
   most 32 of them, rebuilt when a plant changes stage and not at each of the 8 light updates a day.
4. **`Habit`.** A fourth argument, and the only state a shape has: lean, shade stretch and how far
   up the plant has pruned itself, plus the neighbour an ivy has reached. Stepped with the plant on
   the fixed step from `lightMean` and the sun, and **quantised**, so a plant is rebuilt a few times
   in its life and not every frame, and a saved number is a small integer. `HistoryRecord` has to
   carry it, or the scrubber and the time-lapse would show today's shape on last year's plant; that
   needs a snapshot migration.

## Sources

- Barthélémy, D. & Caraglio, Y. (2007). Plant architecture: a dynamic, multilevel and comprehensive
  approach to plant form, structure and ontogeny. *Annals of Botany* 99, 375–407.
  doi 10.1093/aob/mcl260
- Prusinkiewicz, P. & Lindenmayer, A. (1990). *The Algorithmic Beauty of Plants*. Springer.
