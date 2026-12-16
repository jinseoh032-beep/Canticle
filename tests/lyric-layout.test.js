const test=require("node:test");
const assert=require("node:assert/strict");
const {chunks}=require("../lyric-layout");
const measure=text=>Array.from(text).length;

test("wraps long lyrics into slides without changing the source",()=>{
  const source="주의 도를 버리고 헛된 꿈을 좇던 우리들\n거짓과 교만한 마음을 용서하여 주소서";
  const slides=chunks(source,2,12,measure);
  assert.ok(slides.length>1);
  assert.ok(slides.every(slide=>slide.length<=2&&slide.every(line=>measure(line)<=12)));
  assert.equal(slides.flat().join(" ").replace(/\s/g,""),source.replace(/\s/g,""));
});

test("respects one-line slides, verse breaks, and long unspaced words",()=>{
  assert.deepEqual(chunks("가나다라마바사\n\n둘째 줄",1,3,measure),[["가나다"],["라마바"],["사"],["둘째"],["줄"]]);
  assert.deepEqual(chunks("1절 주님\n사랑\n\n후렴",2,20,measure),[["1. 주님","사랑"],["후렴"]]);
});
