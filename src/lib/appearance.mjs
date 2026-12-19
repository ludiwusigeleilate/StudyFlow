export const APPEARANCES=[
  {id:'journal',name:'留白周刊',description:'纸张留白，清晰有序，让学习回到自己的节奏。'},
  {id:'ghibli',name:'吉卜力风格',description:'草木与暖阳，陪你慢慢走过每一个学习日。'},
];

export function normalizeAppearance(value){
  return APPEARANCES.some(appearance=>appearance.id===value)?value:'journal';
}
