const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const AdmZip = require("adm-zip");
const { extractPptxText, extractPptxContent } = require("../score-import");

test("extracts paragraphs in presentation order without splitting formatted runs", () => {
  const zip = new AdmZip();
  zip.addFile("ppt/presentation.xml", Buffer.from(
    '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId r:id="r2"/><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>'
  ));
  zip.addFile("ppt/_rels/presentation.xml.rels", Buffer.from(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/></Relationships>'
  ));
  const slide = content => Buffer.from(`<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${content}</p:sld>`);
  zip.addFile("ppt/slides/slide1.xml", slide("<a:p><a:r><a:t>second</a:t></a:r></a:p>"));
  zip.addFile("ppt/slides/slide2.xml", slide("<p:pic/><a:p><a:r><a:t>one </a:t></a:r><a:r><a:t>&amp; two</a:t></a:r><a:br/><a:r><a:t>three</a:t></a:r></a:p>"));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "canticle-score-test-"));
  const file = path.join(directory, "score.pptx");
  try {
    fs.writeFileSync(file, zip.toBuffer());
    assert.deepEqual(extractPptxText(file), {lyrics:"one & two\nthree\n\nsecond",count:2,imageSlides:1});
  } finally {
    fs.unlinkSync(file);
    fs.rmdirSync(directory);
  }
});

test("extracts embedded raster images in slide order for local OCR", () => {
  const zip = new AdmZip();
  zip.addFile("ppt/presentation.xml", Buffer.from(
    '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>'
  ));
  zip.addFile("ppt/_rels/presentation.xml.rels", Buffer.from(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="slides/slide1.xml"/></Relationships>'
  ));
  zip.addFile("ppt/slides/slide1.xml", Buffer.from(
    '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:pic><p:blipFill><a:blip r:embed="image1"/></p:blipFill></p:pic><a:p><a:r><a:t>가사</a:t></a:r></a:p></p:spTree></p:cSld></p:sld>'
  ));
  zip.addFile("ppt/slides/_rels/slide1.xml.rels", Buffer.from(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="image1" Target="../media/score.png"/></Relationships>'
  ));
  const image = Buffer.from([137,80,78,71,13,10,26,10,1,2,3]);
  zip.addFile("ppt/media/score.png", image);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "canticle-score-image-test-"));
  const file = path.join(directory, "score.pptx");
  try {
    fs.writeFileSync(file, zip.toBuffer());
    const result = extractPptxContent(file);
    assert.equal(result.lyrics, "가사");
    assert.equal(result.imageSlides, 1);
    assert.equal(result.slides.length, 1);
    assert.deepEqual(result.slides[0].images, [image]);
  } finally {
    fs.unlinkSync(file);
    fs.rmdirSync(directory);
  }
});
