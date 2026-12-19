import CLASSIC_QUOTES from './daily-quote-classics.json' with {type:'json'};

const cited=(id,kind,text,author,source,sourceUrl)=>({id,kind,text,author,source,sourceUrl});

const SOURCED=[
  cited('city-lights-tomorrow','movie','明天鸟儿依旧歌唱。','查理·卓别林','电影《城市之光》','https://zh.wikiquote.org/wiki/城市之光'),
  cited('city-lights-brave','movie','勇敢面对生活！','查理·卓别林','电影《城市之光》','https://zh.wikiquote.org/wiki/城市之光'),
  cited('shawshank-hope','movie','希望是美好的，也许是人间至善，而美好的事物永不消逝。','安迪','电影《肖申克的救赎》','https://zh.wikiquote.org/zh-cn/刺激1995'),
  cited('star-wars-force','movie','愿原力与你同在。','欧比王·肯诺比','电影《星球大战》','https://zh.wikiquote.org/wiki/星际大战'),
  cited('journey-spirit','novel','灵根育孕源流出，心性修持大道生。','吴承恩（传）','小说《西游记》第一回','https://zh.wikiquote.org/wiki/西遊記'),
  cited('journey-meeting','novel','一叶浮萍归大海，人生何处不相逢。','吴承恩（传）','小说《西游记》第四十回','https://zh.wikiquote.org/wiki/西遊記'),
  cited('journey-ling-shan','novel','念念回首处，即是灵山。','吴承恩（传）','小说《西游记》第二十四回','https://zh.wikiquote.org/wiki/西遊記'),
  cited('journey-good-and-evil','novel','人心生一念，天地悉皆知。','吴承恩（传）','小说《西游记》第八十七回','https://zh.wikiquote.org/wiki/西遊記'),
  cited('analects-practice','classic','学而时习之，不亦说乎？','孔子','《论语·学而》','https://ctext.org/analects/xue-er'),
  cited('analects-review','classic','温故而知新，可以为师矣。','孔子','《论语·为政》','https://ctext.org/analects/wei-zheng'),
  cited('analects-reflect','classic','学而不思则罔，思而不学则殆。','孔子','《论语·为政》','https://ctext.org/analects/wei-zheng'),
  cited('xunzi-learning','classic','学不可以已。','荀子','《荀子·劝学》','https://ctext.org/xunzi/quan-xue'),
  cited('xunzi-small-streams','classic','不积小流，无以成江海。','荀子','《荀子·劝学》','https://ctext.org/xunzi/quan-xue'),
  cited('xunzi-persistence','classic','锲而不舍，金石可镂。','荀子','《荀子·劝学》','https://ctext.org/xunzi/quan-xue'),
  cited('city-lights-see','movie','是的，现在我能看到了。','卖花女','电影《城市之光》','https://zh.wikiquote.org/wiki/城市之光'),
];

const DAILY_QUOTES=[];
let sourcedIndex=0;
for(let index=0;index<CLASSIC_QUOTES.length;index++){
  DAILY_QUOTES.push(CLASSIC_QUOTES[index]);
  if(sourcedIndex<SOURCED.length&&index+1>=Math.round((sourcedIndex+1)*CLASSIC_QUOTES.length/SOURCED.length))DAILY_QUOTES.push(SOURCED[sourcedIndex++]);
}

export function getDailyQuote(day){
  const timestamp=typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)?Date.parse(`${day}T00:00:00Z`):NaN;
  const valid=Number.isFinite(timestamp)&&new Date(timestamp).toISOString().slice(0,10)===day;
  const ordinal=valid?Math.floor(timestamp/86400000):0;
  return {...DAILY_QUOTES[((ordinal%DAILY_QUOTES.length)+DAILY_QUOTES.length)%DAILY_QUOTES.length]};
}
