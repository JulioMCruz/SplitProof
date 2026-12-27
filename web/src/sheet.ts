// The token, drawn as an engraved share certificate. Its size never changes, because its value does
// not. A split only cuts the same paper into more shares.

const SVG = "http://www.w3.org/2000/svg";
const WIDTH = 480;
const HEIGHT = 300;

/** Fine closed curves, the way banknotes and certificates are engraved. */
function rosette(cx: number, cy: number, radius: number, petals: number, turns: number): string {
  const paths: string[] = [];
  for (let line = 0; line < turns; line++) {
    const phase = (line / turns) * ((2 * Math.PI) / petals);
    let d = "";
    for (let step = 0; step <= 240; step++) {
      const angle = (step / 240) * 2 * Math.PI;
      const r = radius * (0.72 + 0.28 * Math.cos(petals * (angle + phase)));
      const x = cx + r * Math.cos(angle) * 1.25;
      const y = cy + r * Math.sin(angle);
      d += `${step ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    paths.push(`<path d="${d}Z"/>`);
  }
  return paths.join("");
}

function frame(): string {
  let waves = "";
  for (let line = 0; line < 9; line++) {
    let d = "";
    for (let x = 0; x <= WIDTH; x += 4) {
      const y = 9 + 7 * Math.sin((x / WIDTH) * 40 * Math.PI + (line / 9) * 2 * Math.PI);
      d += `${x ? "L" : "M"}${x} ${y.toFixed(1)}`;
    }
    waves += `<path d="${d}"/><path d="${d}" transform="translate(0 ${HEIGHT - 18})"/>`;
  }
  return waves;
}

const engraving = `
  <g fill="none" stroke="currentColor" stroke-width=".55">
    ${rosette(WIDTH / 2, HEIGHT / 2, 108, 14, 12)}
    ${rosette(WIDTH / 2, HEIGHT / 2, 62, 9, 8)}
    ${rosette(62, HEIGHT / 2, 34, 8, 5)}
    ${rosette(WIDTH - 62, HEIGHT / 2, 34, 8, 5)}
    ${frame()}
  </g>`;

/** Four quarters of one drawing, plus the nine other parts of a share after a reverse split. */
export function drawSheet(host: HTMLElement): void {
  const defs = `<svg xmlns="${SVG}" width="0" height="0" style="position:absolute"><symbol id="engraving" viewBox="0 0 ${WIDTH} ${HEIGHT}">${engraving}</symbol></svg>`;
  const quarters = [0, 1, 2, 3]
    .map((i) => {
      const x = (i % 2) * (WIDTH / 2);
      const y = Math.floor(i / 2) * (HEIGHT / 2);
      return `<div class="quarter q${i}">
        <svg viewBox="${x} ${y} ${WIDTH / 2} ${HEIGHT / 2}"><use href="#engraving" width="${WIDTH}" height="${HEIGHT}"/></svg>
        <span><b>1 share</b><i>$100</i></span>
      </div>`;
    })
    .join("");
  const ghosts = Array.from({ length: 9 }, (_, i) => `<i style="--i:${i + 1}"></i>`).join("");
  host.innerHTML = `${defs}<div class="ghosts">${ghosts}</div><div class="paper">${quarters}</div>
    <div class="title"><b data-field="shares">1 share</b><i>ACME</i></div>`;
}
