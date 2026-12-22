// Apply the saved theme before first paint to avoid a flash of the wrong one.
// A file of its own, so that the Content-Security-Policy can refuse inline scripts.
try {
  var t = localStorage.getItem("expense-tracking.theme");
  document.documentElement.dataset.theme = t === "light" ? "light" : "dark";
} catch {
  document.documentElement.dataset.theme = "dark";
}
