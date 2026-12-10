import { parseBrandIdentity } from "./research";

const html = `<html><head><meta name="theme-color" content="#7a1f1f">
<link href="https://fonts.googleapis.com/css2?family=Oswald:wght@500&family=Inter" rel="stylesheet">
<link rel="apple-touch-icon" href="/icon.png">
<style>.a{color:#7a1f1f;background:#c8a24a}.b{color:#7a1f1f;border:#ffffff}.c{background:#c8a24a}</style></head>
<body><header><img src="/images/moon-logo.png" alt="Moon logo"></header>
<img src="/photo.jpg" alt="shop"></body></html>`;
const brand = parseBrandIdentity(html, "https://example.com/about");
if (brand.colors[0] !== "#7a1f1f") throw new Error(`colors ${brand.colors}`);
if (!brand.colors.includes("#c8a24a")) throw new Error("accent missing");
if (brand.logoUrl !== "https://example.com/images/moon-logo.png") throw new Error(`logo ${brand.logoUrl}`);
if (!brand.fonts.includes("Oswald")) throw new Error(`fonts ${brand.fonts}`);
if (brand.themeColor !== "#7a1f1f") throw new Error("theme color");
console.log("research.test.ts: brand identity checks passed");
