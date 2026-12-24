import type { Load } from '@/lib/loading'

const mb = (n: number) => (n / 1e6).toFixed(1)
/** How much of the check has arrived. The bar needs a known size; without one there is only the amount. */
export const LoadBar = ({ load: { got, total } }: { load: Load }) => <div className="load">
  <p>{total ? `${mb(got)} of ${mb(total)} MB is here, unpacked.` : got ? `${mb(got)} MB is here, unpacked.` : 'Waiting for the first part.'}</p>
  {total && <div className="load-bar" role="progressbar" aria-label="Loading the check" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor((got / total) * 100)}><i style={{ transform: `scaleX(${got / total})` }} /></div>}
</div>
