import { wakeOnChange } from '../../rendering/renderDemand'
import { useLapidaryStore } from '../../stores/lapidaryStore'

// loaded with the gem chunk: a paused scene renders again when the stone on the bench changes
wakeOnChange(useLapidaryStore)
