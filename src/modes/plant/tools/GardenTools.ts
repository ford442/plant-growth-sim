/**
 * The garden tools' lazy chunk (issue #104): the palette over the view, the cursor in it and the
 * buttons under the bed list. Loaded by the views that show the bed (`PlantMode.tsx`).
 */
import { wakeOnChange } from '../../../rendering/renderDemand'
import { useToolStore } from '../../../stores/toolStore'

export { BedActions } from './BedActions'
export { ToolCursor } from './ToolCursor'
export { ToolPalette } from './ToolPalette'

// another tool, or another aim, changes the picture while the clock is paused
wakeOnChange(useToolStore)
