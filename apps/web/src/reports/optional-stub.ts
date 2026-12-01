// Stand-in for jsPDF's optional dependencies (html2canvas, dompurify, canvg). They serve only `html()` and
// `addSvgAsImage`, which reports never call, so they are aliased here and never shipped (ADR-0004).
const unavailable = (): never => {
  throw new Error('Not available in Tonnage: jsPDF HTML/SVG-as-image rendering is not bundled.');
};
export default unavailable;
