(function(root, factory){
  if(typeof module==="object"&&module.exports)module.exports=factory();
  else root.CanticleLyricLayout=factory();
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  function wrapLine(line,maxWidth,measure){
    const result=[];
    let current="";
    const words=line.trim().match(/\S+/gu)||[];
    for(const word of words){
      const combined=current?`${current} ${word}`:word;
      if(measure(combined)<=maxWidth){current=combined;continue}
      if(current){result.push(current);current=""}
      if(measure(word)<=maxWidth){current=word;continue}
      const segments=typeof Intl.Segmenter==="function"
        ? Array.from(new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(word),part=>part.segment)
        : Array.from(word);
      for(const segment of segments){
        if(current&&measure(current+segment)>maxWidth){result.push(current);current=""}
        current+=segment;
      }
    }
    if(current)result.push(current);
    return result;
  }
  function chunks(text,per,maxWidth,measure){
    const output=[];
    text.replace(/\r/g,"").split(/\n\s*\n/).forEach(block=>{
      const lines=block.split("\n").flatMap(line=>{
        line=line.trim();
        const match=line.match(/^([0-9]+)\s*(절|장)[.:：\s-]*(.*)$/);
        if(match)line=match[1]+"."+(match[3]?" "+match[3]:"");
        return wrapLine(line,maxWidth,measure);
      });
      for(let index=0;index<lines.length;index+=per)output.push(lines.slice(index,index+per));
    });
    return output;
  }
  return {chunks};
});
