(function(root,factory){
  if(typeof module==="object"&&module.exports)module.exports=factory(require("adm-zip"));
  else root.CanticlePptxAnimation=factory(null);
})(typeof globalThis==="undefined"?this:globalThis,function(AdmZip){
  const effects={
    fade:{preset:10,filter:"fade"},
    fly:{preset:2},
    wipe:{preset:22,filter:"wipe(down)"},
    zoom:{preset:23}
  };
  function slideShapeIds(xml){
    const objects=[...xml.matchAll(/<p:(sp|pic)\b[^>]*>[\s\S]*?<\/p:\1>/g)];
    return objects.map(match=>{
      const id=/<p:cNvPr\b[^>]*\bid="(\d+)"/.exec(match[0]);
      return id?{id:id[1],text:/<p:txBody\b/.test(match[0])}:null;
    }).filter(Boolean);
  }
  function targetsForSlide(xml,plan){
    const objects=slideShapeIds(xml);
    let index=plan.hasBackground?1:0;
    const targets=[];
    for(const layer of plan.layerOrder||["bar","text"]){
      if(layer==="bar"&&plan.hasBar){
        const object=objects[index++];
        if(!object&&plan.barAnimation&&plan.barAnimation!=="none")throw new Error("PPT 애니메이션 자막바 도형을 찾지 못했습니다.");
        if(object&&plan.barAnimation&&effects[plan.barAnimation])targets.push({id:object.id,effect:plan.barAnimation});
      }else if(layer==="text"){
        const object=objects[index++];
        if(!object&&plan.textAnimation&&plan.textAnimation!=="none")throw new Error("PPT 애니메이션 글자 도형을 찾지 못했습니다.");
        if(object?.text&&plan.textAnimation&&effects[plan.textAnimation])targets.push({id:object.id,effect:plan.textAnimation});
      }
    }
    return targets;
  }
  function timingXml(targets){
    if(!targets.length)return "";
    let id=1;
    const next=()=>id++;
    const rootId=next(),sequenceId=next();
    const clickGroups=targets.map(target=>{
      const timingId=next(),conditionId=next(),effectId=next(),setId=next(),shapeId=target.id;
      const effect=effects[target.effect];
      const animationIds=Array.from({length:target.effect==="fly"||target.effect==="zoom"?2:1},next);
      let animation="";
      if(target.effect==="fly"){
        const [xId,yId]=animationIds;
        animation=`<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${xId}" dur="500" fill="hold"/><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_x</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="#ppt_x"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="#ppt_x"/></p:val></p:tav></p:tavLst></p:anim><p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${yId}" dur="500" fill="hold"/><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="1+#ppt_h/2"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="#ppt_y"/></p:val></p:tav></p:tavLst></p:anim>`;
      }else if(target.effect==="zoom"){
        const [widthId,heightId]=animationIds;
        animation=`<p:anim calcmode="lin" valueType="num"><p:cBhvr><p:cTn id="${widthId}" dur="500" fill="hold"/><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_w</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:fltVal val="0"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="#ppt_w"/></p:val></p:tav></p:tavLst></p:anim><p:anim calcmode="lin" valueType="num"><p:cBhvr><p:cTn id="${heightId}" dur="500" fill="hold"/><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_h</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:fltVal val="0"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="#ppt_h"/></p:val></p:tav></p:tavLst></p:anim>`;
      }else{
        const [animId]=animationIds;
        animation=`<p:animEffect transition="in" filter="${effect.filter}"><p:cBhvr><p:cTn id="${animId}" dur="500"/><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl></p:cBhvr></p:animEffect>`;
      }
      return `<p:par><p:cTn id="${timingId}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="${conditionId}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="${effectId}" presetID="${effect.preset}" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="${setId}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>${animation}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
    }).join("");
    const targetsBuild=targets.map(target=>`<p:bldP spid="${target.id}" grpId="0" animBg="1"/>`).join("");
    return `<p:timing><p:tnLst><p:par><p:cTn id="${rootId}" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="${sequenceId}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clickGroups}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst>${targetsBuild}</p:bldLst></p:timing>`;
  }
  function injectSlideTiming(xml,plan){
    const targets=targetsForSlide(xml,plan);
    const timing=timingXml(targets);
    if(!timing)return xml;
    if(/<p:timing\b/.test(xml))throw new Error("슬라이드에 이미 애니메이션 데이터가 있습니다.");
    const shapeTreeEnd=xml.indexOf("</p:cSld>");
    if(shapeTreeEnd<0)throw new Error("PPTX 슬라이드 콘텐츠 끝을 찾지 못했습니다.");
    const slideExtension=xml.indexOf("<p:extLst",shapeTreeEnd+9);
    if(slideExtension>=0)return `${xml.slice(0,slideExtension)}${timing}${xml.slice(slideExtension)}`;
    if(!/<\/p:sld>\s*$/.test(xml))throw new Error("PPTX 슬라이드 XML 끝을 찾지 못했습니다.");
    return xml.replace(/<\/p:sld>\s*$/,`${timing}</p:sld>`);
  }
  async function attachToBrowserZip(blob,plans,JSZip){
    if(!plans.some(plan=>plan&&((plan.barAnimation&&plan.barAnimation!=="none")||(plan.textAnimation&&plan.textAnimation!=="none"))))return blob;
    if(typeof JSZip?.loadAsync!=="function")throw new Error("PPT 애니메이션 압축 도구를 불러오지 못했습니다.");
    const zip=await JSZip.loadAsync(blob);
    for(let index=0;index<plans.length;index++){
      const plan=plans[index];
      if(!plan||(plan.barAnimation==="none"&&plan.textAnimation==="none"))continue;
      const name=`ppt/slides/slide${index+1}.xml`,entry=zip.file(name);
      if(!entry)throw new Error(`PPTX 슬라이드를 찾지 못했습니다: ${index+1}`);
      const xml=await entry.async("string");
      zip.file(name,injectSlideTiming(xml,plan));
    }
    return zip.generateAsync({type:"blob",mimeType:"application/vnd.openxmlformats-officedocument.presentationml.presentation"});
  }
  function attachToNodeZip(buffer,plans){
    if(!AdmZip)throw new Error("PPT 애니메이션 압축 도구를 불러오지 못했습니다.");
    const zip=new AdmZip(buffer);
    for(let index=0;index<plans.length;index++){
      const plan=plans[index];
      if(!plan||(plan.barAnimation==="none"&&plan.textAnimation==="none"))continue;
      const name=`ppt/slides/slide${index+1}.xml`,entry=zip.getEntry(name);
      if(!entry)throw new Error(`PPTX 슬라이드를 찾지 못했습니다: ${index+1}`);
      zip.updateFile(name,Buffer.from(injectSlideTiming(entry.getData().toString("utf8"),plan),"utf8"));
    }
    return zip.toBuffer();
  }
  return {injectSlideTiming,attachToBrowserZip,attachToNodeZip};
});
