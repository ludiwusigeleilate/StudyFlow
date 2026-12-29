// 学习科目的统一配色：纸墨底色上保持低饱和、可区分，并兼顾深色主题。
export const SUBJECT_COLORS = {
  数学: '#3c6e9c',
  英语: '#b07a2c',
  '408': '#2f7d63',
  政治: '#8a5a85',
};

export const SUBJECT_PALETTE = Object.entries(SUBJECT_COLORS).map(([name, color]) => ({ name, color }));
