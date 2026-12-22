// Fichiers binaires intégrés au Worker (règle « Data » de wrangler.toml).
declare module '*.woff2' {
  const contenu: ArrayBuffer;
  export default contenu;
}
declare module '*.png' {
  const contenu: ArrayBuffer;
  export default contenu;
}
