export const recommendationCount = 3;
export const styleCategories = ["商务", "极简", "科技", "创意", "杂志", "复古"] as const;
export const styleTones = ["浅色", "深色", "混合"] as const;

export type StyleCard = {
  id: string;
  name: string;
  label: string;
  categories: readonly string[];
  tone: string;
  keywords?: string;
};

function card(
  id: string,
  name: string,
  label: string,
  tone: typeof styleTones[number],
  categories: readonly (typeof styleCategories[number])[],
  keywords: string,
): StyleCard {
  return { id, name, label, tone, categories, keywords };
}

// Keep the chooser independent of the larger generation contracts. The first
// six covers retain the original homepage order. Tones describe the SVG covers.
export const styleCards: StyleCard[] = [
  card("vintage-editorial", "Vintage Editorial", "复古编辑", "浅色", ["复古", "杂志"], "暖白 印刷 衬线 几何"),
  card("dark-botanical", "Dark Botanical", "暗色植物", "深色", ["杂志", "极简"], "黑色 花卉 光晕 优雅"),
  card("electric-studio", "Electric Studio", "电光蓝", "混合", ["商务", "极简"], "蓝白 分屏 发布会"),
  card("notebook-tabs", "Notebook Tabs", "手账索引", "混合", ["杂志", "复古"], "笔记本 纸张 标签 教学"),
  card("split-pastel", "Split Pastel", "柔和拼色", "浅色", ["创意"], "粉紫 粉彩 分屏"),
  card("swiss-modern", "Swiss Modern", "瑞士现代", "浅色", ["极简", "商务"], "包豪斯 网格 黑白红"),

  card("circuit-blueprint", "Circuit Blueprint", "工程蓝图", "深色", ["科技"], "电路 技术 架构 图纸"),
  card("bold-template-emerald-editorial", "Emerald Editorial", "翡翠绿刊", "浅色", ["商务", "杂志"], "绿色 期刊 年报"),
  card("bold-template-block-frame", "BlockFrame", "积木边框", "浅色", ["创意"], "彩色 色块 粗线"),
  card("bold-template-studio", "Studio", "黑黄工作室", "深色", ["创意", "极简"], "黑色 黄色 高对比 设计"),
  card("paper-ink", "Paper & Ink", "纸墨书刊", "浅色", ["杂志", "复古", "极简"], "书籍 文学 衬线 纸张"),
  card("bold-template-sakura-chroma", "Sakura Chroma", "樱色彩带", "浅色", ["复古", "创意"], "日式 磁带 彩虹"),

  card("bold-template-blue-professional", "Blue Professional", "商务蓝", "浅色", ["商务", "极简"], "蓝色 方案 汇报 路演"),
  card("bold-template-8-bit-orbit", "8-Bit Orbit", "像素轨道", "深色", ["科技", "复古"], "游戏 街机 像素风"),
  card("bold-template-daisy-days", "Daisy Days", "雏菊日记", "浅色", ["创意"], "黄色 手绘 可爱 教育"),
  card("bold-template-editorial-forest", "Editorial Forest", "森林季刊", "混合", ["杂志", "商务"], "绿色 粉色 季报 复盘"),
  card("bold-template-neo-grid-bold", "Neo-Grid Bold", "荧光网格", "混合", ["科技", "创意"], "荧光黄 黑白 分栏 海报"),
  card("bold-template-retro-zine", "Retro Zine", "复古小志", "浅色", ["复古", "杂志"], "印刷 剪贴 纸张"),

  card("neon-cyber", "Neon Cyber", "赛博霓虹", "深色", ["科技"], "未来 网格 发光 赛博朋克"),
  card("bold-template-cartesian", "Cartesian", "几何留白", "浅色", ["极简", "商务"], "米色 中性 温暖"),
  card("bold-template-coral", "Coral", "珊瑚撞色", "混合", ["创意", "杂志"], "红色 斜纹 分屏"),
  card("bold-template-retro-windows", "Retro Windows", "复古视窗", "浅色", ["科技", "复古"], "桌面 像素 系统 窗口 Windows 95"),
  card("bold-template-vellum", "Vellum", "蓝金书页", "深色", ["杂志", "复古"], "深蓝 金色 学术 衬线"),
  card("pastel-geometry", "Pastel Geometry", "粉彩几何", "浅色", ["创意", "极简"], "浅蓝 卡片 胶囊 教学"),

  card("bold-template-signal", "Signal", "深蓝简报", "混合", ["商务"], "报告 金融 机构 分栏"),
  card("bold-template-pin-and-paper", "Pin & Paper", "别针信纸", "浅色", ["创意", "复古"], "黄色 纸张 手写 笔记"),
  card("bold-template-raw-grid", "Raw Grid", "线框网格", "浅色", ["极简", "创意"], "黑白 色块 分栏"),
  card("bold-signal", "Bold Signal", "醒目橙黑", "混合", ["商务", "创意"], "橙色 黑色 融资 路演"),
  card("bold-template-soft-editorial", "Soft Editorial", "柔彩画刊", "浅色", ["杂志", "极简"], "粉色 奶油 暖色"),
  card("terminal-green", "Terminal Green", "绿色终端", "深色", ["科技"], "开发者 代码 命令行 编程 黑客"),

  card("bold-template-editorial-tri-tone", "Editorial Tri-Tone", "三色画刊", "浅色", ["杂志", "创意"], "粉色 黄色 酒红"),
  card("bold-template-bold-poster", "Bold Poster", "红黑海报", "混合", ["创意", "杂志"], "红色 黑白 封面"),
  card("bold-template-cobalt-grid", "Cobalt Grid", "钴蓝方格", "浅色", ["科技", "极简"], "蓝色 坐标 网格 图纸"),
  card("bold-template-grove", "Grove", "墨绿林间", "深色", ["极简", "杂志"], "绿色 植物 自然 森林"),
  card("bold-template-playful", "Playful", "蜜桃趣味", "浅色", ["创意"], "暖色 几何 活泼 发布"),
  card("bold-template-monochrome", "Monochrome", "单色账本", "浅色", ["极简", "商务"], "黑白 纸张 财务 报告"),

  card("creative-voltage", "Creative Voltage", "霓虹电压", "深色", ["科技", "创意"], "蓝色 荧光 未来 分屏"),
  card("bold-template-long-table", "Long Table", "长桌暖宴", "浅色", ["复古", "极简"], "暖白 砖红 餐饮"),
  card("bold-template-scatterbrain", "Scatterbrain", "彩色便签", "浅色", ["创意"], "便利贴 手写 头脑风暴"),
  card("bold-template-broadside", "Broadside", "橙黑大报", "深色", ["杂志", "商务"], "黑色 橙色 海报"),
  card("bold-template-biennale-yellow", "Biennale Yellow", "日光黄", "浅色", ["极简", "杂志"], "黄色 展览 艺术 渐变"),
  card("bold-template-peoples-platform", "People's Platform (Block & Bold)", "蓝橙海报", "混合", ["创意", "复古"], "蓝色 橙色 宣传 活动"),

  card("bold-template-mat", "Mat", "深绿衬纸", "深色", ["复古", "极简"], "绿色 奶油 怀旧"),
  card("bold-template-capsule", "Capsule", "胶囊卡片", "浅色", ["创意", "极简"], "圆角 柔和 粉彩"),
  card("bold-template-stencil-tablet", "Stencil & Tablet", "镂版石刻", "混合", ["复古", "杂志"], "考古 大地色 印刷"),
  card("bold-template-creative-mode", "Creative Mode", "创意色块", "浅色", ["创意"], "绿色 粉色 拼贴"),
  card("bold-template-pink-script", "Pink Script — After Hours", "午夜粉墨", "深色", ["杂志", "创意"], "黑色 粉色 夜晚 手写"),
];

export function filterStyles(
  cards: readonly StyleCard[],
  filters: { category: string; tone: string; query: string },
): StyleCard[] {
  const terms = filters.query.normalize("NFKC").toLowerCase().split(/[\s\p{P}\p{S}]+/u).filter(Boolean);
  return cards.filter(({ name, label, categories, tone, keywords }) => {
    if (filters.category && !categories.includes(filters.category)) return false;
    if (filters.tone && filters.tone !== tone) return false;
    if (!terms.length) return true;
    const text = [name, label, ...categories, tone, keywords].join(" ").toLowerCase();
    return terms.every(term => text.includes(term));
  });
}
