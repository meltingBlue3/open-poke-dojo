// Keep the entire Stage 4 graph (including local storage and art aliases)
// out of builds that have no explicit verification purpose.
if (
  import.meta.env.MODE === "verification" ||
  (import.meta.env.DEV && import.meta.env.MODE === "development")
) {
  void import("./verificationApp");
} else if (import.meta.env.MODE === "rehearsal") {
  void import("./rehearsal/main");
} else {
  const root = document.getElementById("root");
  if (root) {
    const status = document.createElement("main");
    status.textContent = "暂无已批准的卡牌内容包，暂时无法开始对局。";
    root.append(status);
  }
}
