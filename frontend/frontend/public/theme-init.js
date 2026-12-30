// In its own file, not inline, so the Content-Security-Policy can forbid inline scripts.
// Apply the saved theme before first paint so dark-mode users never see a white flash.
(function () {
  try {
    var saved = localStorage.getItem("spendwise-theme") || "system";
    var dark = saved === "dark" || (saved === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
  } catch (e) {}
})();
