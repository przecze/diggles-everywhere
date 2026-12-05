// What the server's own pages (Admin, the gate's, Previews) once did with inline handlers (onclick=, onsubmit=...) and
// style attributes, which the Content-Security-Policy forbids (securityHeaders.ts, no 'unsafe-inline' since 2026-11-25):
//   data-confirm="…" on a form    asks before it is sent
//   data-query="name=n" on a form  sends its field `n` in the address too, as ?name=…
//   data-select on an input        selects its text when it gets the focus
//   data-copy on a button          copies the input before the button's paragraph, says so on the button
//   data-w="40"                    a bar's width in percent
//   data-bg="#345"                 a background colour (an avatar's)
// The page's template carries it as a bare <script>, which `withNonce` marks as allowed.
export const PAGE_ACTIONS = `<script>(function(){
function run(){[].forEach.call(document.querySelectorAll("[data-w]"),function(e){e.style.width=e.dataset.w+"%"});
[].forEach.call(document.querySelectorAll("[data-bg]"),function(e){e.style.backgroundColor=e.dataset.bg})}
document.addEventListener("submit",function(e){var f=e.target;
if(f.dataset.confirm&&!confirm(f.dataset.confirm))return e.preventDefault();
if(f.dataset.query){var q=f.dataset.query.split("="),u=new URL(f.action);u.searchParams.set(q[0],f.elements[q[1]].value);f.action=u.href}},true);
document.addEventListener("focusin",function(e){var t=e.target;if(t.matches&&t.matches("[data-select]"))t.select()});
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-copy]");if(!b)return;var i=b.parentNode.previousSibling;
navigator.clipboard.writeText(i.value).then(function(){b.textContent="Copied \\u2713"},function(){i.select();b.textContent="Press and hold the link to copy"})});
if(document.readyState=="loading")document.addEventListener("DOMContentLoaded",run);else run()})()</script>`;
