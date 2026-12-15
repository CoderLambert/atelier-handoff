/**
 * @file 提供音色工作台的角色音色模板、默认值及双语语言选项。
 * @implementation 模板描述与台词作为可编辑示例内容保留原文，标签和语言显示名只保存双语词条键并在渲染时翻译。
 * @updated 2026-12-16T12:00:00+08:00
 */
export type StudioTemplateLabelKey =
  | 'settings.voiceStudioTplCharmingFemale'
  | 'settings.voiceStudioTplNarrator'
  | 'settings.voiceStudioTplChenPingan'
  | 'settings.voiceStudioTplNingYao'
  | 'settings.voiceStudioTplQiJingchun'
  | 'settings.voiceStudioTplAliang'
  | 'settings.voiceStudioTplLuchen';

export interface StudioTemplate {
  id: string;
  labelKey: StudioTemplateLabelKey;
  presetName: string;
  instruct: string;
  text: string;
  emoMode: 0 | 3;
  emoText: string;
}

export const DEFAULT_STUDIO_TEMPLATE: StudioTemplate = {
  id: 'charming_female',
  labelKey: 'settings.voiceStudioTplCharmingFemale',
  presetName: '御姐_性感魅惑',
  instruct:
    '成熟女性声音，嗓音低柔磁性、带着慵懒气声与几分魅惑笑意，感情细腻丰富，语速偏慢而富有层次感。',
  text: '夜色还早呢，急着走什么呀？坐下来陪我喝完这杯茶，你想听的故事，我慢慢讲给你听。',
  emoMode: 0,
  emoText: '',
};

export const STUDIO_TEMPLATES: readonly StudioTemplate[] = [
  DEFAULT_STUDIO_TEMPLATE,
  {
    id: 'narrator',
    labelKey: 'settings.voiceStudioTplNarrator',
    presetName: '剑来_01_旁白_说书叙事',
    instruct:
      '沉稳厚重的青年或中年男声，有声书说书质感，咬字清晰有颗粒感，语速不疾不徐，带着历史沧桑感与故事代入感。',
    text: '天地浩然，一剑开山。骊珠洞天三十六巷，故事便从那年春风吹过泥瓶巷开始。',
    emoMode: 0,
    emoText: '',
  },
  {
    id: 'chen_pingan',
    labelKey: 'settings.voiceStudioTplChenPingan',
    presetName: '剑来_02_陈平安_问剑',
    instruct:
      '清朗干脆的青年男声，声音质朴扎实而不轻飘，透着一股倔强与不卑不亢的坚定，语速平稳，字字落地有声。',
    text: '你既然要讲道理，那我陈平安今天便站在剑气长城上，一剑一剑跟你讲个明白。',
    emoMode: 3,
    emoText: '平静坚定、不卑不亢',
  },
  {
    id: 'ning_yao',
    labelKey: 'settings.voiceStudioTplNingYao',
    presetName: '剑来_03_宁姚_剑修少女',
    instruct:
      '清冷利落的少女女声，音色偏亮偏脆，说话言简意赅，尾音收得干脆果断，隐约带着几分冷傲与剑气锋芒。',
    text: '少废话，剑修出剑哪有那么多弯弯绕绕，不服气就拔剑打过再说。',
    emoMode: 0,
    emoText: '',
  },
  {
    id: 'qi_jingchun',
    labelKey: 'settings.voiceStudioTplQiJingchun',
    presetName: '剑来_04_齐静春_先生温润',
    instruct:
      '温润如玉的儒雅青年男声，气口柔和松弛，语速偏慢而从容，带着读书人的宽厚、悲悯与春风化雨般的笃定。',
    text: '天下道理，终究讲究一个心安。遇事不决，可问春风，春风不语，即随本心。',
    emoMode: 0,
    emoText: '',
  },
  {
    id: 'aliang',
    labelKey: 'settings.voiceStudioTplAliang',
    presetName: '剑来_06_阿良_江湖剑客',
    instruct:
      '潇洒不羁的江湖青年男剑客声音，声线明亮松弛，语速略快带点漫不经心的调侃与坏笑，透着狡黠与十足的自信豪气。',
    text: '哎呀，可别误会，我叫阿良，善良的良嘛！这天下剑法千千万，真要讲起道理来，还是我这把剑最合你心意。',
    emoMode: 3,
    emoText: '潇洒不羁、带点坏笑、戏谑狡黠又漫不经心',
  },
  {
    id: 'luchen',
    labelKey: 'settings.voiceStudioTplLuchen',
    presetName: '剑来_10_陆沉_跳脱道人',
    instruct:
      '跳脱话痨的青年男声，语调轻快多变、眉飞色舞，带着吊儿郎当和故弄玄虚的戏谑感，尾音常有灵动的拖腔与笑意。',
    text: '哎哟，福生无量天尊！贫道掐指一算哪，你今日印堂发亮，这桩买卖合该请我喝一壶上好的青梅酒才是！',
    emoMode: 3,
    emoText: '吊儿郎当、故弄玄虚、眉飞色舞又带着笑意',
  },
];

export type StudioLanguage = 'Chinese' | 'Auto' | 'English' | 'Japanese';

export type StudioLanguageLabelKey =
  | 'settings.voiceStudioLanguageChinese'
  | 'settings.voiceStudioLanguageAuto'
  | 'settings.voiceStudioLanguageEnglish'
  | 'settings.voiceStudioLanguageJapanese';

export const STUDIO_LANGUAGES: readonly {
  value: StudioLanguage;
  labelKey: StudioLanguageLabelKey;
}[] = [
  { value: 'Chinese', labelKey: 'settings.voiceStudioLanguageChinese' },
  { value: 'Auto', labelKey: 'settings.voiceStudioLanguageAuto' },
  { value: 'English', labelKey: 'settings.voiceStudioLanguageEnglish' },
  { value: 'Japanese', labelKey: 'settings.voiceStudioLanguageJapanese' },
];
