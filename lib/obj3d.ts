// The 3D object shown for a company, picked from its public title. Each has a still (/3d/<id>-s.webp) and a 20-frame turn
// (/3d/<id>.webp, 5 columns by 4 rows, -32 to +32 degrees), which OBJ_SCRIPT loads when the card is near the screen.
const RULES: [RegExp, string, string][] = [
  [/toy|learning|kids/i, "toys", "#ffe3b0"], [/jewel|gold/i, "jewel", "#f6dcd3"], [/naval|defen|ship|marine/i, "ship", "#c9e2ee"],
  [/ethanol|distill|chemical|refin/i, "distil", "#fbe3a6"], [/waste|compost|recycl|environment/i, "waste", "#d3e8cb"],
  [/oil|food|agri/i, "oil", "#f9dfa9"], [/software|\bAI\b|tech|data|collections/i, "ai", "#cdeadf"],
];
const BY_ID: Record<string, [string, string]> = { milk: ["milk", "#cfe3f4"], ring: ["ring", "#f8d6d3"], food: ["food", "#dfe3ea"], case: ["case", "#fbd5c4"], pet: ["pet", "#c9ecdf"] };

export function objFor(title: string): [string, string] {
  const r = RULES.find(([re]) => re.test(title));
  return r ? [r[1], r[2]] : ["bell", "#f7e3b4"];
}
export const objById = (id: string): [string, string] => BY_ID[id] ?? ["bell", "#f7e3b4"];
export const objHtml = ([id, tint]: [string, string], cls = "") => `<figure class="o3 ${cls}" data-o3="${id}" style="--tint:${tint}" aria-hidden="true"><i><img src="/3d/${id}-s.webp" alt="" width="360" height="360" loading="lazy" decoding="async"></i></figure>`;

/** Turns the objects: a slow sway while on screen, and towards the pointer on a computer. Still when motion is reduced. */
export const OBJ_SCRIPT = `(function(){if(matchMedia("(prefers-reduced-motion:reduce)").matches||!("IntersectionObserver" in window))return;
var L=new Map(),run=0;function set(o){var f=Math.max(0,Math.min(19,Math.round(9.5+o.a*9.5)));if(f!==o.f){o.f=f;o.el.style.backgroundPosition=(f%5)*25+"% "+Math.floor(f/5)*33.3333+"%"}}
function tick(t){run=0;L.forEach(function(o){if(!o.on||!o.ok)return;var g=o.p===null?Math.sin(t/1900+o.s)*.62:o.p;o.a+=(g-o.a)*.09;set(o);run=1});if(run)requestAnimationFrame(tick)}
function go(){if(!run){run=1;requestAnimationFrame(tick)}}
var io=new IntersectionObserver(function(es){es.forEach(function(e){var o=L.get(e.target);o.on=e.isIntersecting;if(o.on&&!o.ld){o.ld=1;var im=new Image();im.onload=function(){o.el.style.backgroundImage="url("+im.src+")";set(o);o.el.classList.add("on");o.ok=1;go()};im.src="/3d/"+e.target.dataset.o3+".webp"}});go()},{rootMargin:"120px"});
window.btbObjects=function(root){root.querySelectorAll("[data-o3]").forEach(function(f,i){if(L.has(f))return;var o={el:f.firstElementChild,a:-.3,f:-1,s:i*.9,p:null,on:false,ok:0};L.set(f,o);io.observe(f);
var h=f.closest("a,.bx-hero,article")||f;h.addEventListener("pointermove",function(e){if(e.pointerType==="touch")return;var r=h.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*2-1,y=(e.clientY-r.top)/r.height*2-1;o.p=x;h.style.setProperty("--rx",(-y*3).toFixed(2)+"deg");h.style.setProperty("--ry",(x*4).toFixed(2)+"deg")});
h.addEventListener("pointerleave",function(){o.p=null;h.style.removeProperty("--rx");h.style.removeProperty("--ry")})})};window.btbObjects(document)})();`;
