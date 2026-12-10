import type {
  AppSettings,
  Chapter,
  Flashcard,
  StudyTask,
  Subject,
} from '../types/models';
import { MATH2_FORMULAS } from '../data/math2Data';
import { MECH_CARDS } from '../data/mechData';

export function getTodayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DEFAULT_OTA_MANIFEST_URL =
  'https://github.com/z2976636392-hash/selfproving/releases/download/ota-latest/version.json';

export const DEFAULT_OTA_MIRROR_PREFIX = 'https://ghfast.top/';

export function createDefaultOtaConfig() {
  return {
    manifestUrl: DEFAULT_OTA_MANIFEST_URL,
    autoCheck: true,
    useChinaMirror: true,
    mirrorPrefix: DEFAULT_OTA_MIRROR_PREFIX,
  };
}

export function createDefaultSettings(): AppSettings {
  return {
    id: 'main',
    targetSchool: '西安交通大学',
    targetMajor: '机械工程（专硕）',
    examDate: '2027-12-19',
    dailyGoalMinutes: 360,
    pomodoroMinutes: 45,
    motto: '精勤求学 · 敦笃励志 · 果毅力行 · 忠恕任事',
    themeMode: 'light',
    aiConfig: {
      baseUrl: '',
      apiKey: '',
      model: '',
      temperature: 0.4,
      includeProgressContext: true,
      reasoningEffort: 'auto',
      availableModels: [],
      endpoints: [],
      activeEndpointId: '',
    },
    otaConfig: createDefaultOtaConfig(),
  };
}

export const INITIAL_SUBJECTS: Subject[] = [
  {
    id: 'math2',
    name: '数学二（高数 + 线代）',
    shortName: '数二',
    subtitle: '高等数学 80% · 线性代数 20%',
    color: '#0F4C81',
    targetScore: 125,
    enabled: true,
    order: 1,
    isBuiltin: true,
  },
  {
    id: 'english2',
    name: '英语二',
    shortName: '英二',
    subtitle: '词汇 · 阅读 · 翻译 · 图表作文',
    color: '#0D9488',
    targetScore: 78,
    enabled: true,
    order: 2,
    isBuiltin: true,
  },
  {
    id: 'mech-design',
    name: '机械设计基础',
    shortName: '机械',
    subtitle: '西交大专硕专业课（机原 + 机设）',
    color: '#D97706',
    targetScore: 125,
    enabled: true,
    order: 3,
    isBuiltin: true,
  },
  {
    id: 'politics',
    name: '思想政治理论',
    shortName: '政治',
    subtitle: '通用统考政治（可在设置中按阶段显隐）',
    color: '#DC2626',
    targetScore: 72,
    enabled: true,
    order: 4,
    isBuiltin: true,
  },
];

export function createInitialChapters(now = Date.now()): Chapter[] {
  const rows: Array<Omit<Chapter, 'mastery' | 'note' | 'order' | 'updatedAt'>> = [
    // 数学二 - 高等数学
    {
      id: 'm2-gs-1',
      subjectId: 'math2',
      groupName: '高等数学',
      title: '函数、极限与连续',
      keyPoints: [
        '等价无穷小替换与泰勒展开：$e^x, \\sin x, \\cos x, \\ln(1+x), (1+x)^\\alpha$',
        '七种未定式极限计算、洛必达法则与夹逼准则',
        '函数间断点分类与闭区间连续函数性质',
      ],
    },
    {
      id: 'm2-gs-2',
      subjectId: 'math2',
      groupName: '高等数学',
      title: '一元函数微分学',
      keyPoints: [
        '导数定义与可微性判断、分段函数分界点导数',
        '隐函数求导、参数方程二阶导数、反函数求导',
        '高阶导数（莱布尼茨公式与泰勒系数法）',
      ],
    },
    {
      id: 'm2-gs-3',
      subjectId: 'math2',
      groupName: '高等数学',
      title: '微分中值定理与导数应用',
      keyPoints: [
        '罗尔、拉格朗日、柯西、泰勒中值定理构造辅助函数',
        '单调性、极值、凹凸性、拐点、渐近线与方程根个数',
        '数二高频特色：曲率公式 $K = \\frac{|y\'\'|}{(1+y\'^2)^{3/2}}$ 与曲率半径',
      ],
    },
    {
      id: 'm2-gs-4',
      subjectId: 'math2',
      groupName: '高等数学',
      title: '一元函数积分学与应用',
      keyPoints: [
        '第一/二类换元、分部积分、有理函数与三角有理式积分',
        '变限积分求导、反常积分敛散性判别（比较与极限审敛法）',
        '数二物理与几何应用：旋转体体积/侧面积、弧长、形心、液体压力与变力做功',
      ],
    },
    {
      id: 'm2-gs-5',
      subjectId: 'math2',
      groupName: '高等数学',
      title: '多元函数微分学',
      keyPoints: [
        '偏导数、全微分定义与连续/可偏导/可微关系',
        '多元复合函数链式求导与隐函数存在定理求导',
        '二元函数无条件极值（$AC-B^2$ 判别）与拉格朗日乘数法',
      ],
    },
    {
      id: 'm2-gs-6',
      subjectId: 'math2',
      groupName: '高等数学',
      title: '二重积分',
      keyPoints: [
        '直角坐标系交换积分次序与极坐标系变换（$dxdy = rdrd\\theta$）',
        '区域对称性（奇偶性）与变量轮换对称性化简',
        '含绝对值与分段函数的二重积分拆分',
      ],
    },
    {
      id: 'm2-gs-7',
      subjectId: 'math2',
      groupName: '高等数学',
      title: '常微分方程',
      keyPoints: [
        '一阶可分离、齐次、一阶线性与伯努利微分方程',
        '可降阶高阶方程（$y\'\'=f(x,y\')$ 与 $y\'\'=f(y,y\')$）',
        '二阶常系数齐次与非齐次线性微分方程（特征根与待定系数法）',
      ],
    },
    // 数学二 - 线性代数
    {
      id: 'm2-xd-1',
      subjectId: 'math2',
      groupName: '线性代数',
      title: '行列式',
      keyPoints: [
        '行列式性质与按行/列展开、拉普拉斯展开',
        '爪型、三对角、范德蒙德及抽象矩阵行列式计算',
      ],
    },
    {
      id: 'm2-xd-2',
      subjectId: 'math2',
      groupName: '线性代数',
      title: '矩阵及其运算',
      keyPoints: [
        '逆矩阵、伴随矩阵核心公式 $AA^* = A^*A = |A|E$、$|A^*| = |A|^{n-1}$',
        '初等变换与初等矩阵（左行右列）、分块矩阵求逆与矩阵的秩',
      ],
    },
    {
      id: 'm2-xd-3',
      subjectId: 'math2',
      groupName: '线性代数',
      title: '向量组与线性方程组',
      keyPoints: [
        '向量组线性相关/无关、等价向量组与极大线性无关组',
        '齐次基础解系与非齐次通解结构、方程组公共解与同解问题',
      ],
    },
    {
      id: 'm2-xd-4',
      subjectId: 'math2',
      groupName: '线性代数',
      title: '特征值、特征向量与相似对角化',
      keyPoints: [
        '$\\sum \\lambda_i = \\text{tr}(A)$ 与 $\\prod \\lambda_i = |A|$',
        '相似对角化充要条件与实对称矩阵正交对角化步骤',
      ],
    },
    {
      id: 'm2-xd-5',
      subjectId: 'math2',
      groupName: '线性代数',
      title: '二次型',
      keyPoints: [
        '配方法与正交变换化二次型为标准形、规范形与惯性指数',
        '合同判定与正定二次型充要条件（各阶顺序主子式 $> 0$ / 特征值全正）',
      ],
    },

    // 英语二
    {
      id: 'en2-1',
      subjectId: 'english2',
      groupName: '基础积累',
      title: '大纲词汇与熟词僻义',
      keyPoints: [
        '考研英语二核心词根词缀与真题高频复现词',
        '熟词僻义与固定搭配（如 address 处理、compromise 妥协/损害）',
      ],
    },
    {
      id: 'en2-2',
      subjectId: 'english2',
      groupName: '基础积累',
      title: '长难句语法切分',
      keyPoints: [
        '找主干（主谓宾）→ 剥离修饰成分（定语/状语/同位语从句、非谓语）',
        '倒装、强调、虚拟语气与省略结构识别',
      ],
    },
    {
      id: 'en2-3',
      subjectId: 'english2',
      groupName: '题型专项',
      title: '阅读理解 Part A（40分）',
      keyPoints: [
        '英语二侧重细节定位、同义改写与逻辑因果，切忌过度推断',
        '掌握细节题、例证题、态度题、词汇题、主旨题五大题型套路',
      ],
    },
    {
      id: 'en2-4',
      subjectId: 'english2',
      groupName: '题型专项',
      title: '新题型与完形填空（20分）',
      keyPoints: [
        '多项对应（人名/机构观点匹配）与小标题对应（抓段落核心词）',
        '完形填空逻辑关系词（转折/因果/递进）与红花绿叶词汇搭配',
      ],
    },
    {
      id: 'en2-5',
      subjectId: 'english2',
      groupName: '题型专项',
      title: '英译汉段落翻译（15分）',
      keyPoints: [
        '准确传达语义、符合中文表达习惯，善用词性转换与长定语拆分',
        '历年英语二真题人物传记与商业科普话题精练',
      ],
    },
    {
      id: 'en2-6',
      subjectId: 'english2',
      groupName: '写作专项',
      title: '应用文小作文 & 图表大作文（25分）',
      keyPoints: [
        '小作文（10分）：建议信、邀请信、道歉信、告示、邮件格式与功能句',
        '大作文（15分）：动态/静态图表（柱状、折线、饼图、表格）三段式与原因评论库',
      ],
    },

    // 机械设计基础（西交大专硕核心）
    {
      id: 'mech-p-1',
      subjectId: 'mech-design',
      groupName: '机械原理',
      title: '平面机构结构分析与自由度',
      keyPoints: [
        '自由度公式 $F = 3n - 2P_L - P_H$，准确识别复合铰链、局部自由度与虚约束',
        '机构具有确定运动的条件（原动件数等于自由度）与高副低代',
      ],
    },
    {
      id: 'mech-p-2',
      subjectId: 'mech-design',
      groupName: '机械原理',
      title: '平面机构运动分析（瞬心法与图解法）',
      keyPoints: [
        '瞬心总数 $K = \\frac{N(N-1)}{2}$，熟练应用三心定理找瞬心求传动比',
        '同一构件两点间速度/加速度矢量方程与哥氏加速度判定',
      ],
    },
    {
      id: 'mech-p-3',
      subjectId: 'mech-design',
      groupName: '机械原理',
      title: '平面连杆机构及其设计',
      keyPoints: [
        '铰链四杆机构曲柄存在条件（格拉肖夫定理：最短杆+最长杆 $\\le$ 其余两杆之和）',
        '急回特性与行程速比系数 $K = \\frac{180^\\circ + \\theta}{180^\\circ - \\theta}$、最小传动角 $\\gamma_{\\min}$ 与死点位置',
      ],
    },
    {
      id: 'mech-p-4',
      subjectId: 'mech-design',
      groupName: '机械原理',
      title: '凸轮机构及其设计',
      keyPoints: [
        '等速（刚性冲击）、等加速等减速（柔性冲击）、余弦/正弦加速度运动规律',
        '反转法设计凸轮廓线、基圆半径 $r_0$ 与压力角 $\\alpha$ 及自锁的关系',
      ],
    },
    {
      id: 'mech-p-5',
      subjectId: 'mech-design',
      groupName: '机械原理',
      title: '齿轮机构及其设计',
      keyPoints: [
        '渐开线齿廓啮合定传动比特性、标准直齿几何尺寸与正确啮合条件（$m_1=m_2, \\alpha_1=\\alpha_2$）',
        '连续传动条件 $\\varepsilon_\\alpha > 1$、根切现象与不根切最少齿数 $z_{\\min} = 17$、斜齿轮当量齿数 $z_v = z / \\cos^3\\beta$',
      ],
    },
    {
      id: 'mech-p-6',
      subjectId: 'mech-design',
      groupName: '机械原理',
      title: '轮系及其传动比计算',
      keyPoints: [
        '定轴轮系传动比大小与转向判定（画箭头/外啮合次数 $(-1)^m$）',
        '周转轮系转化机构法 $i_{1k}^H = \\frac{\\omega_1 - \\omega_H}{\\omega_k - \\omega_H}$ 与复合轮系拆分联立',
      ],
    },
    {
      id: 'mech-p-7',
      subjectId: 'mech-design',
      groupName: '机械原理',
      title: '机械平衡与速度波动调节',
      keyPoints: [
        '刚性转子静平衡（1个平面，$\\sum m_i \\vec{r}_i = 0$）与动平衡（2个校正平面，力与力偶均平衡）',
        '周期性速度波动与飞轮转动惯量估算 $J_F \\approx \\frac{\\Delta W_{\\max}}{\\omega_m^2 \\delta}$',
      ],
    },
    {
      id: 'mech-d-1',
      subjectId: 'mech-design',
      groupName: '机械设计',
      title: '螺纹联接与螺旋传动',
      keyPoints: [
        '螺纹副效率与自锁条件 $\\psi \\le \\varphi_v$、常用防松方法分类（摩擦/机械/永久防松）',
        '螺栓组受力分析（横向力、旋转力矩、倾覆力矩、轴向力）与紧螺栓变载荷强度计算',
      ],
    },
    {
      id: 'mech-d-2',
      subjectId: 'mech-design',
      groupName: '机械设计',
      title: '键、花键与轴毂联接',
      keyPoints: [
        '普通平键截面尺寸 $b\\times h$ 按轴径查表、长度 $L$ 按轮毂长度确定',
        '平键静联接校核挤压强度、动联接校核耐磨性（压强）',
      ],
    },
    {
      id: 'mech-d-3',
      subjectId: 'mech-design',
      groupName: '机械设计',
      title: '带传动与链传动',
      keyPoints: [
        '柔韧体摩擦欧拉公式 $F_1 / F_2 = e^{f\\alpha}$、弹性滑动（不可避免）与打滑（过载失效）区别',
        '带应力分析（紧边拉应力 + 离心拉应力 + 小带轮弯曲应力）、链传动多边形效应',
      ],
    },
    {
      id: 'mech-d-4',
      subjectId: 'mech-design',
      groupName: '机械设计',
      title: '齿轮传动强度设计',
      keyPoints: [
        '五大失效形式与设计准则（闭式软齿面按接触设计、硬齿面按弯曲设计）',
        '直齿、斜齿、圆锥齿轮各分力（$F_t, F_r, F_a$）方向判断——必考计算核心！',
      ],
    },
    {
      id: 'mech-d-5',
      subjectId: 'mech-design',
      groupName: '机械设计',
      title: '蜗杆传动',
      keyPoints: [
        '正确啮合条件（$m_{x1}=m_{t2}, \\alpha_{x1}=\\alpha_{t2}, \\gamma_1=\\beta_2$ 且旋向相同）',
        '左右手定则判蜗轮转向与受力、闭式蜗杆传动热平衡计算与散热措施',
      ],
    },
    {
      id: 'mech-d-6',
      subjectId: 'mech-design',
      groupName: '机械设计',
      title: '滚动轴承组合与寿命计算',
      keyPoints: [
        '基本额定寿命公式 $L_{10h} = \\frac{10^6}{60n}\\left(\\frac{C}{P}\\right)^\\varepsilon$（球轴承 $\\varepsilon=3$，滚子轴承 $\\varepsilon=10/3$）',
        '角接触球轴承/圆锥滚子轴承面对面与背靠背安装、派生轴向力 $F_s$ 与放松/压紧判断',
      ],
    },
    {
      id: 'mech-d-7',
      subjectId: 'mech-design',
      groupName: '机械设计',
      title: '轴系结构设计与改错',
      keyPoints: [
        '弯扭合成当量弯矩 $M_e = \\sqrt{M^2 + (\\alpha T)^2}$ 计算',
        '轴系结构改错高频点：套筒/轴肩定位、键槽同母线、轴承拆装与润滑密封、联轴器定位',
      ],
    },

    // 思想政治理论
    {
      id: 'pol-1',
      subjectId: 'politics',
      groupName: '核心模块',
      title: '马克思主义基本原理（马原）',
      keyPoints: [
        '唯物论、辩证法、认识论、唯物史观与政治经济学核心概念',
        '选择题重理解应用，分析题重点背诵辩证法与认识论原理',
      ],
    },
    {
      id: 'pol-2',
      subjectId: 'politics',
      groupName: '核心模块',
      title: '毛中特与新思想',
      keyPoints: [
        '社会主义改造、改革开放与新时代战略布局要点',
        '结合当年时政热点梳理选择题干扰项',
      ],
    },
    {
      id: 'pol-3',
      subjectId: 'politics',
      groupName: '核心模块',
      title: '中国近现代史纲要（史纲）',
      keyPoints: [
        '按时间轴串联重要会议、土地政策与统一战线演变',
      ],
    },
    {
      id: 'pol-4',
      subjectId: 'politics',
      groupName: '核心模块',
      title: '思想道德与法治（思修）',
      keyPoints: [
        '人生观、理想信念、中国精神、社会主义核心价值观与法治思维',
      ],
    },
    {
      id: 'pol-5',
      subjectId: 'politics',
      groupName: '冲刺模块',
      title: '当代世界经济与政治 & 肖四肖八',
      keyPoints: [
        '后期 11-12 月集中刷肖八选择题 + 肖四大题背诵',
      ],
    },
  ];

  return rows.map((row, idx) => ({
    ...row,
    mastery: 0,
    note: '',
    order: idx + 1,
    updatedAt: now,
  }));
}

export function createMathHandbookFlashcards(now = Date.now()): Flashcard[] {
  return MATH2_FORMULAS.map((f, idx) => ({
    id: `fc-${f.id}`,
    subjectId: 'math2',
    category: f.category,
    front: `**${f.title}**\n\n${f.prompt}`,
    back: f.formula,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: now + idx,
    createdAt: now + idx,
  }));
}

export function createMechHandbookFlashcards(now = Date.now()): Flashcard[] {
  return MECH_CARDS.map((c, idx) => ({
    id: `fc-${c.id}`,
    subjectId: 'mech-design',
    category: c.bookName,
    front: `**${c.title}**\n\n${c.prompt}`,
    back: c.content,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: now + 100 + idx,
    createdAt: now + 100 + idx,
  }));
}

export function createInitialFlashcards(): Flashcard[] {
  // On-demand review deck: starts empty with zero backlog;
  // cards enter automatically when marked weak/starred or saved from AI.
  return [];
}

export function createInitialTasks(now = Date.now()): StudyTask[] {
  const today = getTodayDateKey(new Date(now));
  return [
    {
      id: 'task-init-1',
      subjectId: 'math2',
      title: '高数：复习极限与泰勒展开并刷 15 道基础题',
      dateKey: today,
      estimatedMinutes: 90,
      completed: false,
      createdAt: now,
    },
    {
      id: 'task-init-2',
      subjectId: 'english2',
      title: '英语二：抽背 20 个高频词 + 精读 1 篇真题阅读',
      dateKey: today,
      estimatedMinutes: 60,
      completed: false,
      createdAt: now + 1,
    },
    {
      id: 'task-init-3',
      subjectId: 'mech-design',
      title: '机械设计基础：梳理平面机构自由度计算与虚约束案例',
      dateKey: today,
      estimatedMinutes: 75,
      completed: false,
      createdAt: now + 2,
    },
  ];
}
