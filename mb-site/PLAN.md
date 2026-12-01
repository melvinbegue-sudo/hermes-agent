# Site 3D MB NUTRITION — plan

Reference: Melvin's video of the "BRUNA" coffee site (PRISMA web design studio): giant bold wordmark hero,
cinematic 3D product scene, scroll story of full-bleed sections, a single rotating 3D hero object per offer
("Three roasts"), and an interactive section where hundreds of beans pile up and react to the cursor
("Stir the beans"), footer CTA. Frames: /tmp/claude-0/-home-user-hermes-agent/17c9ae5a-bdaf-5768-aae6-2c7d9e70d68e/scratchpad/ref3d/contact.png

Owner decisions:
- Audience: both — individuals (coaching 87 €/mois) + a "Salles partenaires" section for gym managers.
- Look: light premium, consistent with the app (warm light ground, huge black type like "BRUNA", very colourful
  realistic 3D food popping out). No black+gold. French copy, "vous", few words.
- Foods in 3D: brocoli, tomate, avocat (coupé, noyau), œuf, fruits rouges (myrtilles, framboises).
- Render: realistic studio look, real-time WebGL (Three.js), physical materials, soft shadows, environment light;
  objects rotate, fall and react to mouse and touch.
- CTAs: WhatsApp for now (individuals: "Bonjour Melvin, je veux commencer le suivi MB NUTRITION (87 €/mois)",
  gyms: "Bonjour Melvin, je gère une salle et je veux parler d'un partenariat MB NUTRITION"). Number: 33611552661.
  Show the number as selectable text too (wa.me links may not open in every viewer). Stripe link later
  (config const STRIPE_LINK = "" → if set, primary CTA uses it).
- Hosting: claude.ai artifact (public link). Later maybe mb-nutritions.com.

Artifact constraints (CSP): scripts only from cdn.jsdelivr.net/npm, unpkg, cdnjs (exact pinned versions);
fonts only Google Fonts; no other network (no fetch to other hosts, no external images/models). Own files
(js/json/glb) can be published beside index.html and fetched by relative URL. Page ≤ 16 MB.
index.html has NO <!doctype>/<html>/<head>/<body> (wrapped at publish); put <title>MB NUTRITION</title>
and <meta name="claude:viewport-fit-sides" content="cover"> at the top; side gutter
padding-left/right: max(16px, env(safe-area-inset-*)); no horizontal scroll at 390px; respect
prefers-reduced-motion (static, still beautiful); page must look complete without scrolling
(no opacity:0 waiting for observers). Single light look is allowed (state it, set body background).
Performance: one WebGL renderer shared by all sections (or at most two), pause rendering when off-screen,
cap DPR at 2 (1.5 on mobile), instancing for many objects, no filter:blur on moving things,
mobile fallback with fewer objects. Target 60 fps on a mid laptop, smooth on iPhone.

Code layout (no bundler):
- mb-site/index.html — markup + CSS + importmap for three.
- mb-site/foods3d.js — ES module: `export function makeFood(type, THREE, opts) -> THREE.Object3D`
  types: "brocoli" | "tomate" | "avocat" | "oeuf" | "myrtille" | "framboise"; each ~unit size (fits in a 1-unit
  sphere), centred, physically-based materials; plus `export function makeFoodLow(type, THREE)` (lighter
  version for instancing/physics, < 2k triangles) and `export const FOOD_TYPES`.
- mb-site/site.js — ES module: scenes, scroll story, physics pile, interactions; imports ./foods3d.js.
- three: pin three@0.160.0 from cdn.jsdelivr.net/npm (importmap "three" and "three/addons/").
