import chitarra from './assets/gate/chitarra.webp'
import fern from './assets/gate/fern.webp'
import lily from './assets/gate/lily.webp'
import nautilo from './assets/gate/nautilo.webp'
import sirene from './assets/gate/sirene.webp'
import spiaggia from './assets/gate/spiaggia.webp'
import wave from './assets/gate/wave.webp'

/** A wall beside the door: paintings of the demo, in the public domain (internal/server/sample/README.md). */
export const GateArt = () => (
  <div className="gate-art" aria-hidden="true">
    {[wave, fern, lily, chitarra, spiaggia, nautilo, sirene].map((src) => (
      <img key={src} src={src} alt="" />
    ))}
    <i className="colours">
      <b />
      <b />
      <b />
      <b />
      <b />
    </i>
  </div>
)
