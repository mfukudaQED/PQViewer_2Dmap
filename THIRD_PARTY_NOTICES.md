# Notices and provenance

Project-owned source is covered by MPL-2.0. Existing PQViewer_3DXR SpatialPlot2D source and the PQViewer_Line UI CSS are reused under the existing project license; corresponding editable source is included. The original files and both repositories remain unchanged.

- SpatialPlot2D source: PQViewer_3DXR commit ae292a5. Existing grid, color, contours, renderer, tile-backing, contour-worker, and settings/spec code.
- UI CSS: https://github.com/mfukudaQED/PQViewer_Line, index.html blob cffac0b63984d13c4c6924dec0d38dbf8dfdb1bb.
- Fredoka and Nunito: local WOFF2 files and font CSS reused from PQViewer_3DXR; respective OFL texts in assets/licenses.
- MathJax: local tex-svg.js reused from PQViewer_3DXR; MathJax Apache-2.0, TeX font OFL, and SRE notices in assets/licenses.
- Matplotlib v3.10.8: six 256-sample RGB colormap tables from lib/matplotlib/_cm_listed.py. Original table values retained; linear interpolation between samples. See https://github.com/matplotlib/matplotlib/tree/v3.10.8 and assets/licenses/Matplotlib-LICENSE.txt. No Matplotlib runtime dependency.

- PDF: jsPDF 3.0.3 and svg2pdf.js 2.5.0 UMD distributions from npm via jsDelivr, MIT. Main license files and upstream dependency license texts in assets/licenses. Release-lockfile dependencies include @babel/runtime, fflate, fast-png, iobuffer, cssesc, font-family-papandreou, specificity, svgpath. Optional HTML/canvas conversion packages are not used.
- Reference source: https://github.com/parallax/jsPDF/tree/v3.0.3 and https://github.com/yWorks/svg2pdf.js/tree/v2.5.0.

The public preview excludes private development records, test fixtures and Git history.

M2 Revision 02: Control Panel gear SVG, search button SVG, settings detail buttons and selected UI CSS reused from sibling PQViewer_3DXR `viewer3d/preview/index.html` (MPL-2.0). Adapted event bindings in app.js.
