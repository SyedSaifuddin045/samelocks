import recorded from '@/data/recorded.json'
import '@/styles/share.css'
import { KeyPair } from '@/components/KeyPair'
import { Mark } from '@/components/Shell'
import { cutsFor, fromGrids } from '@/lib/model'

const r = recorded.report as never as { source: never; target: never; verdicts: never }
/** The picture shown when someone shares the site. `scripts/share-image.mts` takes it from here. */
export default function Share() {
  return <div id="share-image" className="share-image"><p className="share-mark"><Mark />SameLocks</p><h1>You moved your app to AWS. Do the locks still work?</h1><KeyPair cuts={cutsFor(fromGrids(r.source, r.target, r.verdicts), 'stranger')} tag="Stranger" settled /></div>
}
