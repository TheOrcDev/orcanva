/* oxlint-disable unicorn/prefer-module, import/no-absolute-path -- Affinity requires its bundled CommonJS SDK and absolute virtual module paths. */
// Execute with Affinity's execute_script MCP tool after prepare-real-device-mockups.mjs.
// The metadata constant below comes from Blender camera projections.
const { Application } = require("/application.js");
const { Document, FileExportOptions, FileExportArea } = require("/document.js");
const { Bitmap } = require("/rasterobject.js");
const {
  ImageNodeDefinition,
  RasterNodeDefinition,
  MaskRasterNodeDefinition,
  NodeChildType,
} = require("/nodes.js");
const { Transform } = require("/geometry.js");

const ROOT = `${Application.userDesktopPath}/Orcanva Mockups`;
const METADATA = {
  "laptop-angle": {
    corners: [
      {
        x: 683.7912,
        y: 88.308,
      },
      {
        x: 1418.1953,
        y: 254.1016,
      },
      {
        x: 1305.6871,
        y: 807.1883,
      },
      {
        x: 571.2829,
        y: 641.3947,
      },
    ],
    height: 1200,
    screenAspect: 1.6,
    width: 1600,
  },
  "laptop-front": {
    corners: [
      {
        x: 299.1305,
        y: 79.2032,
      },
      {
        x: 1300.8696,
        y: 79.2032,
      },
      {
        x: 1300.8696,
        y: 705.0978,
      },
      {
        x: 299.1305,
        y: 705.0978,
      },
    ],
    height: 1200,
    screenAspect: 1.6,
    width: 1600,
  },
  "phone-angle": {
    corners: [
      {
        x: 319.2579,
        y: 229.6073,
      },
      {
        x: 849.4461,
        y: 188.9149,
      },
      {
        x: 849.4461,
        y: 1350.0274,
      },
      {
        x: 319.2579,
        y: 1390.7198,
      },
    ],
    height: 1600,
    screenAspect: 0.47058823529411764,
    width: 1200,
  },
  "phone-front": {
    corners: [
      {
        x: 209.0909,
        y: 181.8181,
      },
      {
        x: 790.9091,
        y: 181.8181,
      },
      {
        x: 790.9091,
        y: 1418.1819,
      },
      {
        x: 209.0909,
        y: 1418.1819,
      },
    ],
    height: 1600,
    screenAspect: 0.47058823529411764,
    width: 1000,
  },
};
// Close only saved output documents from an earlier run of this script.
for (const doc of Document.all) {
  if (
    doc.path.startsWith(`${ROOT}/`) &&
    doc.path.endsWith(".af") &&
    !doc.needsSaving
  ) {
    doc.close();
  }
}
const png = FileExportOptions.createWithPresetName("PNG");
const summaries = [];
for (const [id, meta] of Object.entries(METADATA)) {
  const kind = id.startsWith("phone") ? "phone" : "laptop";
  const folder = `${ROOT}/${id}`;
  const doc = Document.load(`${folder}/base.png`);
  const [base] = [...doc.currentSpread.children];
  base.userDescription = "01 Device — Blender Cycles";
  const image = Bitmap.loadFromFile(`${ROOT}/${kind}-screen.png`);
  const def = ImageNodeDefinition.create(image.format).setBitmap(image);
  const [tl, tr, , bl] = meta.corners;
  const xf = new Transform();
  const values = [
    (tr.x - tl.x) / image.width,
    (bl.x - tl.x) / image.height,
    tl.x,
    (tr.y - tl.y) / image.width,
    (bl.y - tl.y) / image.height,
    tl.y,
  ];
  for (let i = 0; i < 6; i += 1) {
    xf.data[i] = values[i];
  }
  def.transform = xf;
  def.userDescription = `02 SCREEN — Replace image (${image.width} × ${image.height})`;
  doc.addNode(def);
  const screen = doc.selection.firstNode;
  const maskBitmap = Bitmap.loadFromFile(
    `${ROOT}/${kind}-screen-mask.png`,
    doc.maskFormat
  );
  const screenMask = MaskRasterNodeDefinition.create(maskBitmap);
  screenMask.userDescription =
    "Rounded screen — preserve when replacing artwork";
  doc.addNode(screenMask, screen, NodeChildType.Enclosure);
  const overlayBitmap = Bitmap.loadFromFile(`${folder}/overlay.png`);
  const overlayDef = RasterNodeDefinition.create(
    overlayBitmap.format
  ).setBitmap(overlayBitmap);
  overlayDef.userDescription = "03 Glass reflections";
  doc.selection = null;
  doc.addNode(overlayDef);
  const overlay = doc.selection.firstNode;
  const mask = Bitmap.loadFromFile(`${folder}/mask.png`);
  const maskDef = RasterNodeDefinition.create(mask.format).setBitmap(mask);
  maskDef.userDescription = "04 Screen mask — technical export (hidden)";
  doc.selection = null;
  doc.addNode(maskDef);
  const technicalMask = doc.selection.firstNode;
  doc.setVisible(false, technicalMask);
  const area = FileExportArea.createForWholeDocument();
  doc.export(`${folder}/mockup.png`, png, area);
  doc.setVisible(false, screen);
  doc.setVisible(false, overlay);
  doc.export(`${folder}/base-export.png`, png, area);
  doc.setVisible(false, base);
  doc.setVisible(true, overlay);
  doc.export(`${folder}/overlay-export.png`, png, area);
  doc.setVisible(false, overlay);
  doc.setVisible(true, technicalMask);
  doc.export(`${folder}/mask-export.png`, png, area);
  doc.setVisible(false, technicalMask);
  doc.setVisible(true, base);
  doc.setVisible(true, screen);
  doc.setVisible(true, overlay);
  doc.selection = screen;
  doc.saveAs(`${folder}/${id}.af`);
  summaries.push({
    id,
    layers: [...doc.currentSpread.children].map((n) => n.userDescription),
    path: doc.path,
    uuid: doc.sessionUuid,
  });
}
console.log(JSON.stringify(summaries));
