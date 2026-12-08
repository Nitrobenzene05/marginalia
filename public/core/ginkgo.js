// Page visibility already pauses the scene. Also pause ginkgo in a visible but unfocused window.
function syncGinkgoFocus() {
  document.documentElement.toggleAttribute('data-ginkgo-blurred', !document.hasFocus());
}

window.addEventListener('focus', syncGinkgoFocus);
window.addEventListener('blur', syncGinkgoFocus);
syncGinkgoFocus();
