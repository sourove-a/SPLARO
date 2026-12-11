/**
 * Boot-time hero intro (before React).
 *
 * The home hero used to sit on a near-black canvas until its photograph
 * arrived, so a slow connection saw a black screen. The hero now opens on a
 * light SPLARO canvas with the mark breathing in the centre, and this script
 * tells the CSS when the first photograph is actually ready to show.
 *
 * `html[data-hero-intro]` walks through three states:
 *   pending   → intro canvas + mark, photo and copy held back
 *   revealing → photo fades in while zooming out, copy rises in
 *   (removed) → normal hero rules take over again
 *
 * Load events do not bubble, so one capture listener on `document` sees the
 * hero image whenever it mounts — first paint or a later visit to `/`. The
 * attribute is only ever set by this script, so with JavaScript off nothing is
 * held back and the hero shows as before. Every path ends in a reveal: an
 * error, a video poster or a missing image all fall through to the safety
 * timer, so the intro can never trap the page.
 *
 * Static string, no user input — safe as an inline script under the existing
 * CSP (`script-src 'self' 'unsafe-inline'`).
 */
export const HERO_INTRO_SCRIPT = `(function(){var html=document.documentElement;var KEY="data-hero-intro";var REVEAL_MS=2000;var SAFETY_MS=5000;var state="idle";var safety=0;var reveal=0;function isHeroMedia(el){return !!(el&&el.classList&&(el.classList.contains("hero-bg-image")||el.classList.contains("hero-bg-video"))&&el.closest&&el.closest(".home-hero-slider"))}function finish(){clearTimeout(reveal);html.removeAttribute(KEY);state="done"}function show(){if(state!=="pending")return;state="revealing";clearTimeout(safety);html.setAttribute(KEY,"revealing");reveal=setTimeout(finish,REVEAL_MS)}function arm(){if(state==="pending"||state==="revealing")return;state="pending";html.setAttribute(KEY,"pending");clearTimeout(safety);safety=setTimeout(show,SAFETY_MS)}function scan(){var hero=document.querySelector(".home-hero-slider");if(!hero)return null;var media=hero.querySelector(".hero-slide .hero-bg-image");if(!media){if(hero.querySelector(".hero-bg-fallback,.hero-bg-embed"))return false;return null}if(media.complete&&media.naturalWidth>0)return false;return true}function onMedia(e){if(state==="pending"&&isHeroMedia(e.target))show()}document.addEventListener("load",onMedia,true);document.addEventListener("loadeddata",onMedia,true);document.addEventListener("error",function(e){if(state==="pending"&&isHeroMedia(e.target))show()},true);var reduce=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;if(reduce)return;var visited=false;try{visited=sessionStorage.getItem("splaro-hero-intro")==="1"}catch(e){}if(visited)return;function check(){var need=scan();if(need===true){arm();try{sessionStorage.setItem("splaro-hero-intro","1")}catch(e){}}return need!==null}if(document.readyState==="loading"){var obs=new MutationObserver(function(){if(check())obs.disconnect()});obs.observe(html,{childList:true,subtree:true});document.addEventListener("DOMContentLoaded",function(){obs.disconnect();check()},{once:true})}else{check()}})();`
