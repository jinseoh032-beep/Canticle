const test = require("node:test");
const assert = require("node:assert/strict");
const AdmZip = require("adm-zip");
const { DOMParser } = require("@xmldom/xmldom");
const { injectSlideTiming, attachToNodeZip } = require("../pptx-animation");

const slideXml = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree>
  <p:sp><p:nvSpPr><p:cNvPr id="2" name="Bar"/></p:nvSpPr><p:spPr/></p:sp>
  <p:sp><p:nvSpPr><p:cNvPr id="3" name="Lyrics"/></p:nvSpPr><p:spPr/><p:txBody/></p:sp>
</p:spTree></p:cSld></p:sld>`;

test("adds independent bar and text entrance effects targeting their PPTX shapes", () => {
  const plan = {
    hasBackground:false,
    hasBar:true,
    layerOrder:["bar","text"],
    barAnimation:"fade",
    textAnimation:"zoom"
  };
  const output = injectSlideTiming(slideXml, plan);
  const errors = [];
  const document = new DOMParser({errorHandler:{warning:message=>errors.push(message),error:message=>errors.push(message),fatalError:message=>errors.push(message)}})
    .parseFromString(output, "application/xml");
  assert.deepEqual(errors, []);
  const effects = Array.from(document.getElementsByTagNameNS("http://schemas.openxmlformats.org/presentationml/2006/main", "animEffect"));
  const targets = Array.from(document.getElementsByTagNameNS("http://schemas.openxmlformats.org/presentationml/2006/main", "spTgt"))
    .map(element=>element.getAttribute("spid"));
  assert.equal(effects.length, 1);
  assert.equal(effects[0].getAttribute("filter"), "fade");
  assert.deepEqual([...new Set(targets)], ["2","3"]);
  assert.match(output, /<p:anim calcmode="lin" valueType="num">/);
  assert.match(output, /<p:bldP spid="2"/);
  assert.match(output, /<p:bldP spid="3"/);
});

test("leaves slides unchanged when effects are disabled and updates PPTX archive otherwise", () => {
  const noEffects = {hasBackground:false,hasBar:true,layerOrder:["bar","text"],barAnimation:"none",textAnimation:"none"};
  assert.equal(injectSlideTiming(slideXml, noEffects), slideXml);
  const zip = new AdmZip();
  zip.addFile("ppt/slides/slide1.xml", Buffer.from(slideXml));
  const output = attachToNodeZip(zip.toBuffer(), [{...noEffects,textAnimation:"fly",barAnimation:"wipe"}]);
  const result = new AdmZip(output).getEntry("ppt/slides/slide1.xml").getData().toString("utf8");
  assert.match(result, /filter="wipe\(down\)"/);
  assert.match(result, /<p:attrName>ppt_y<\/p:attrName>/);
});

test("targets layers after a background picture and inserts timing outside shape extensions", () => {
  const xml=`<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
    <p:cSld><p:spTree>
      <p:pic><p:nvPicPr><p:cNvPr id="2" name="Background"/></p:nvPicPr></p:pic>
      <p:pic><p:nvPicPr><p:cNvPr id="3" name="Bar"/></p:nvPicPr></p:pic>
      <p:sp><p:nvSpPr><p:cNvPr id="4" name="Lyrics"/></p:nvSpPr><p:txBody/></p:sp>
      <p:extLst><p:ext/></p:extLst>
    </p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr><p:extLst><p:ext/></p:extLst></p:sld>`;
  const output=injectSlideTiming(xml,{
    hasBackground:true,
    hasBar:true,
    layerOrder:["bar","text"],
    barAnimation:"fly",
    textAnimation:"fade"
  });
  const cSldEnd=output.indexOf("</p:cSld>");
  const timingStart=output.indexOf("<p:timing>");
  const slideExtensions=output.indexOf("<p:extLst",cSldEnd);
  assert.ok(timingStart>cSldEnd);
  assert.ok(timingStart<slideExtensions);
  assert.match(output,/<p:spTgt spid="3"\/>/);
  assert.match(output,/<p:spTgt spid="4"\/>/);
});
