import { Bar, Button, Stage, Window, type Act } from '../../kit';
import drive from './drive.jpg';
import './fahrsim.css';

// The driving-test simulator in one loop. The menu sits over its own blurred
// 3D scene, as in the real game; the cursor picks the test drive, the scene
// comes into focus and the examiner gives the first instruction; the record
// sheet arrives as a satellite with its pass stamp. "Nochmal" on the sheet is
// the visible cause of the reset back to the menu.
//
// Real strings: the product's title, two mode names, the examiner's label and
// instruction, the sheet's title, its verdict and its button. The 3D frame is
// a real capture from the game; everything else is placeholder.

type Scene = 'menu' | 'drive' | 'report';
type S = { scene: Scene; examiner: boolean; report: boolean };

const initial: S = { scene: 'menu', examiner: false, report: false };
const POSTER: S = { scene: 'report', examiner: false, report: true };
const REST = { wide: { x: 560, y: 380 }, compact: { x: 300, y: 322 } };

async function script(a: Act<S>) {
  await a.wait(800);
  a.mark('menu');
  await a.move('exam');
  await a.wait(260);
  await a.click();
  await a.set({ scene: 'drive' });
  await a.wait(700);
  a.mark('drive');
  await a.set({ examiner: true });
  await a.wait(2600);
  a.mark('report');
  await a.set({ scene: 'report', examiner: false, report: true });
  await a.wait(2600);
  await a.move({ at: 'again', x: 0.86, y: 0.72 });
  await a.wait(240);
  await a.click();
  await a.set({ report: false });
  await a.wait(300);
  await a.set({ scene: 'menu' });
  await a.wait(500);
  await a.move(a.layout === 'compact' ? REST.compact : REST.wide);
  await a.wait(900);
}

export default function Fahrsim() {
  return (
    <Stage<S>
      width={760}
      height={440}
      compact={{ below: 760, width: 358, height: 352 }}
      theme="dark"
      initial={initial}
      poster={POSTER}
      script={script}
      cursor={{ at: REST }}
      className="fs"
    >
      {(s, _rect, layout) => (
        <Window url="abuzar-rasool.github.io/fahrpruefung-simulator" className="fs-win">
          <div className="fs-body" data-scene={s.scene}>
            <div className="fs-scene" style={{ backgroundImage: `url(${drive})` }} />
            <div className="fs-menu" aria-hidden={s.scene !== 'menu'}>
              <div className="fs-title">
                Fahrprüfung <em>Simulator</em>
              </div>
              <span className="fs-lede">
                <Bar w={layout === 'compact' ? 220 : 380} h={7} tone={2} />
                {layout === 'wide' && <Bar w={290} h={7} tone={2} />}
              </span>
              <div className="fs-modes">
                <div className="fs-mode fs-mode--exam" data-target="exam" data-cursor="pointer">
                  <span className="fs-mode__name">Prüfungsfahrt</span>
                  <span className="fs-mode__lines">
                    <Bar w={170} h={6} className="fs-ink-dark" />
                    <Bar w={120} h={6} className="fs-ink-dark" />
                  </span>
                </div>
                <div className="fs-mode">
                  <span className="fs-mode__name">Üben mit Hilfen</span>
                  <span className="fs-mode__lines">
                    <Bar w={160} h={6} tone={2} />
                    <Bar w={130} h={6} tone={2} />
                  </span>
                </div>
                {layout === 'wide' && (
                  <>
                    <div className="fs-mode fs-mode--quiet">
                      <Bar w={110} h={9} tone={3} />
                      <Bar w={150} h={6} tone={2} />
                    </div>
                    <div className="fs-mode fs-mode--quiet">
                      <Bar w={96} h={9} tone={3} />
                      <Bar w={140} h={6} tone={2} />
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="fs-sheet" data-on={s.report || undefined}>
              <div className="fs-sheet__head">
                <span className="fs-sheet__title">Prüfprotokoll</span>
                <span className="fs-stamp">Bestanden</span>
              </div>
              {[150, 118, 136].map((w, i) => (
                <div key={i} className="fs-sheet__row">
                  <Bar w={w} h={6} className="fs-paper-ink" />
                  <span className="fs-meter">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              ))}
              <Button variant="primary" size="small" className="fs-again" data-target="again" data-cursor="pointer">
                Nochmal
              </Button>
            </div>
            <div className="fs-hud" data-on={s.scene === 'drive' || undefined}>
              <span className="fs-hud__speed">
                28<small>km/h</small>
              </span>
              <span className="fs-hud__gear">D</span>
              <span className="fs-hud__limit">30</span>
            </div>
            <div className="fs-examiner" data-on={s.examiner || undefined}>
              <span className="fs-examiner__who">Prüfer</span>
              <span className="fs-examiner__say">Bitte fahren Sie los.</span>
            </div>
          </div>
        </Window>
      )}
    </Stage>
  );
}
