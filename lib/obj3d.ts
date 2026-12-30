// The 3D piece shown for a company (gunmetal, gold and glass, on a dark ground), picked from its public title. Each has a still (/3d/<id>-s.webp) and a 20-frame turn
// (/3d/<id>.webp, 5 columns by 4 rows, -32 to +32 degrees), which OBJ_SCRIPT loads when the card is near the screen.
const RULES: [RegExp, string][] = [
  [/toy|learning|kids/i, "toys"], [/jewel|gold/i, "jewel"], [/naval|defen|ship|marine/i, "ship"], [/ethanol|distill|chemical|refin/i, "distil"],
  [/waste|compost|recycl|environment/i, "waste"], [/oil|food|agri/i, "oil"], [/software|\bAI\b|tech|data|collections/i, "ai"],
];
const KNOWN = new Set(["milk", "ring", "food", "case", "pet"]);
export const objFor = (title: string) => RULES.find(([re]) => re.test(title))?.[1] ?? "bell";
export const objById = (id: string) => (KNOWN.has(id) ? id : "bell");
export const objHtml = (id: string, cls = "") => `<figure class="o3 ${cls}" data-o3="${id}" aria-hidden="true"><i><img src="/3d/${id}-s.webp" alt="" width="400" height="334" loading="lazy" decoding="async"></i></figure>`;

/** Turns the objects: a slow sway while on screen, and towards the pointer on a computer. Still when motion is reduced.
 *  On a phone or tablet the small pictures on cards stay still: turning one means loading a 2000-pixel sheet of 20 frames
 *  and redrawing from it many times a second, which made scrolling stutter on iPhones for a picture 100 pixels wide. */
export const OBJ_SCRIPT = `(function(){if(matchMedia("(prefers-reduced-motion:reduce)").matches||!("IntersectionObserver" in window))return;
var L=new Map(),run=0;function set(o){var f=Math.max(0,Math.min(19,Math.round(9.5+o.a*9.5)));if(f!==o.f){o.f=f;o.el.style.backgroundPosition=(f%5)*25+"% "+Math.floor(f/5)*33.3333+"%"}}
function tick(t){run=0;L.forEach(function(o){if(!o.on||!o.ok)return;var g=o.p===null?Math.sin(t/1900+o.s)*.62:o.p;o.a+=(g-o.a)*.09;set(o);run=1});if(run)requestAnimationFrame(tick)}
function go(){if(!run){run=1;requestAnimationFrame(tick)}}
var io=new IntersectionObserver(function(es){es.forEach(function(e){var o=L.get(e.target);o.on=e.isIntersecting;if(o.on&&!o.ld){o.ld=1;var im=new Image();im.onload=function(){o.el.style.backgroundImage="url("+im.src+")";set(o);o.el.classList.add("on");o.ok=1;go()};im.src="/3d/"+e.target.dataset.o3+".webp"}});go()},{rootMargin:"120px"});
var touch=matchMedia("(pointer:coarse)").matches;
window.btbObjects=function(root){root.querySelectorAll("[data-o3]").forEach(function(f,i){if(L.has(f))return;if(touch&&f.clientWidth<180)return;var o={el:f.firstElementChild,a:-.3,f:-1,s:i*.9,p:null,on:false,ok:0};L.set(f,o);io.observe(f);
var h=f.closest("a,.bx-hero,article")||f;h.addEventListener("pointermove",function(e){if(e.pointerType==="touch")return;var r=h.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*2-1,y=(e.clientY-r.top)/r.height*2-1;o.p=x;h.style.setProperty("--rx",(-y*3).toFixed(2)+"deg");h.style.setProperty("--ry",(x*4).toFixed(2)+"deg")});
h.addEventListener("pointerleave",function(){o.p=null;h.style.removeProperty("--rx");h.style.removeProperty("--ry")})})};window.btbObjects(document)})();`;

/** A card's picture: the desk's own upload when there is one, else the 3D object for its title. */
export const dealFigure = (d: { art?: string | null; title: string; company: string; logo?: string | null }) => (d.logo ? logoFigure({ id: "", name: d.company, logo: d.logo }, "deal-art") : d.art?.startsWith("<img") ? `<figure class="deal-art" aria-hidden="true">${d.art}</figure>` : objHtml(objFor(d.title), "deal-art"));

/** A named company: its own logo on a plain plate once the desk has uploaded one, the 3D piece until then. */
export const logoFigure = (x: { id: string; name: string; logo?: string | null; dark?: boolean }, cls = "") => (x.logo ? `<figure class="logo-plate ${x.dark ? "dark " : ""}${cls}"><img src="${x.logo}" alt="${x.name.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)} logo" loading="lazy" decoding="async"></figure>` : objHtml(objById(x.id), cls));

const attr = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** The small picture on a fact card: the company's logo as a badge, the desk's uploaded picture, or the 3D piece. */
/** Two letters for a company without a logo: the first letters of its first two words, or the first two letters of a single word. */
export const initials = (name: string) => {
  const w = name.replace(/\(.*?\)/g, " ").split(/[^A-Za-z0-9]+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] ?? "?").slice(0, 2)).toUpperCase();
};
/** A letter plate for a company whose logo the desk has not uploaded yet: dark metal with gold initials, never a borrowed picture. */
export const monoHtml = (name: string) => `<span class="fc-pic"><span class="mono" aria-hidden="true">${initials(name)}</span></span>`;
export const chipHtml = (src: string, name: string, bare = false) => `<span class="fc-pic"><img class="${bare ? "bare" : "chip"}" src="${src}" alt="${attr(name)} logo" loading="lazy" decoding="async"></span>`;
export const dealPic = (d: { art?: string | null; title: string; company: string; logo?: string | null }) =>
  (d.logo ? chipHtml(d.logo, d.company) : d.art?.startsWith("<img") ? `<span class="fc-pic up">${d.art}</span>` : objHtml(objFor(d.title), "fc-pic"));
