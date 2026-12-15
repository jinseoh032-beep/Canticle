const path = require("path");
const crypto = require("crypto");
const AdmZip = require("adm-zip");
const { DOMParser } = require("@xmldom/xmldom");

const presentationNS = "http://schemas.openxmlformats.org/presentationml/2006/main";
const drawingNS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const officeRelationshipNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelationshipNS = "http://schemas.openxmlformats.org/package/2006/relationships";
const supportedImagePath = /^ppt\/media\/[^/]+\.(?:png|jpe?g|bmp|tiff?)$/i;
const MAX_XML_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 100 * 1024 * 1024;
const MAX_IMAGES = 40;

function readXml(zip, name) {
  const entry = zip.getEntry(name);
  if (!entry) throw new Error(`PPTX에 필요한 파일이 없습니다: ${name}`);
  if(entry.header.size>MAX_XML_BYTES)throw new Error(`PPTX XML 파일이 너무 큽니다: ${name}`);
  const errors = [];
  const parser = new DOMParser({errorHandler:{
    warning: message=>errors.push(message),
    error: message=>errors.push(message),
    fatalError: message=>errors.push(message)
  }});
  const document = parser.parseFromString(entry.getData().toString("utf8"), "application/xml");
  if (errors.length || !document.documentElement) throw new Error(`PPTX XML을 읽을 수 없습니다: ${name}`);
  return document;
}

function relationshipTargets(document) {
  const targets = new Map();
  for (const rel of Array.from(document.getElementsByTagNameNS(packageRelationshipNS, "Relationship"))) {
    if (rel.getAttribute("TargetMode") !== "External") {
      targets.set(rel.getAttribute("Id"), rel.getAttribute("Target"));
    }
  }
  return targets;
}

function paragraphText(paragraph) {
  let text = "";
  function visit(node) {
    if (node.nodeType !== 1) return;
    if (node.namespaceURI === drawingNS && node.localName === "t") text += node.textContent;
    else if (node.namespaceURI === drawingNS && node.localName === "br") text += "\n";
    else for (let child=node.firstChild; child; child=child.nextSibling) visit(child);
  }
  visit(paragraph);
  return text.trim();
}

function extractPptxContent(filePath) {
  const zip = new AdmZip(filePath);
  const presentation = readXml(zip, "ppt/presentation.xml");
  const presentationRelationships = relationshipTargets(readXml(zip, "ppt/_rels/presentation.xml.rels"));
  const slides = [];
  let imageSlides = 0;
  let totalImageBytes = 0;
  let imageCount = 0;
  let skippedImages = 0;
  for (const slide of Array.from(presentation.getElementsByTagNameNS(presentationNS, "sldId"))) {
    const target = presentationRelationships.get(slide.getAttributeNS(officeRelationshipNS, "id"));
    if (!target) throw new Error("PPTX 슬라이드 연결을 찾지 못했습니다.");
    const slidePath = target.startsWith("/") ? target.slice(1) : path.posix.normalize("ppt/" + target);
    if (!/^ppt\/slides\/[^/]+\.xml$/i.test(slidePath)) throw new Error("PPTX 슬라이드 경로가 올바르지 않습니다.");
    const document = readXml(zip, slidePath);
    const pictures = Array.from(document.getElementsByTagNameNS(presentationNS, "pic"));
    const blips = Array.from(document.getElementsByTagNameNS(drawingNS, "blip"));
    if (pictures.length || blips.length) imageSlides++;
    const paragraphs = Array.from(document.getElementsByTagNameNS(drawingNS, "p"), paragraphText).filter(Boolean);
    const images = [];
    const relationshipPath = path.posix.join(path.posix.dirname(slidePath), "_rels", `${path.posix.basename(slidePath)}.rels`);
    const slideRelationships = zip.getEntry(relationshipPath)
      ? relationshipTargets(readXml(zip, relationshipPath))
      : new Map();
    const seenImages = new Set();
    for (const blip of blips) {
      const imageTarget = slideRelationships.get(blip.getAttributeNS(officeRelationshipNS, "embed"));
      if (!imageTarget) continue;
      const imagePath = imageTarget.startsWith("/")
        ? imageTarget.slice(1)
        : path.posix.normalize(path.posix.join(path.posix.dirname(slidePath), imageTarget));
      if (!supportedImagePath.test(imagePath)){skippedImages++;continue}
      const entry = zip.getEntry(imagePath);
      if (!entry) continue;
      if(entry.header.size>MAX_IMAGE_BYTES||totalImageBytes+entry.header.size>MAX_TOTAL_IMAGE_BYTES||imageCount>=MAX_IMAGES){skippedImages++;continue}
      const data = entry.getData();
      const hash = crypto.createHash("sha256").update(data).digest("hex");
      if (seenImages.has(hash)) continue;
      seenImages.add(hash);
      images.push(data);
      totalImageBytes+=data.length;
      imageCount++;
    }
    slides.push({text:paragraphs.join("\n").trim(),images});
  }
  const lyrics = slides.map(slide=>slide.text).filter(Boolean).join("\n\n");
  return {lyrics,count:slides.filter(slide=>slide.text).length,imageSlides,slides,skippedImages};
}

function extractPptxText(filePath) {
  const {lyrics,count,imageSlides}=extractPptxContent(filePath);
  return {lyrics,count,imageSlides};
}

module.exports = { extractPptxText, extractPptxContent };
