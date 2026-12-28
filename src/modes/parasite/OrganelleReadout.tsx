import { PARASITE_GLOSSARY } from '../../content/glossary.parasite'
import { Term } from '../../components/learn/Term'
import { pm } from '../../i18n/parasite'

/** The organelle view: the parts counted. */
export function OrganelleReadout() {
  return (
    <div className="kv-grid">
      <span>{pm.info.subpellicular}</span>
      <b>{pm.info.subpellicularValue}</b>
      <span>
        <Term term={PARASITE_GLOSSARY.conoid} />
      </span>
      <b>{pm.info.conoidValue}</b>
      <span>{pm.info.apicoplast}</span>
      <b>{pm.info.apicoplastValue}</b>
      <span>{pm.info.denseGranules}</span>
      <b>{pm.info.denseGranulesValue}</b>
    </div>
  )
}
