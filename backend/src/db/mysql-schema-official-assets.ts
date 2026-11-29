/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * MySQL — U2 官方主体资产库：asset_styles / drama_asset_refs 建表 +
 * 官方主体种子（角色 12 + 场景 8 + 道具 2，public-domain 文学形象与经典原型自写文案）。
 * 种子幂等：official_key WHERE NOT EXISTS，重跑不覆盖管理员编辑。
 */
export const mysqlSchemaOfficialAssetStatements: string[] = [
  `CREATE TABLE IF NOT EXISTS asset_styles (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    asset_type VARCHAR(16) NOT NULL,
    asset_id INT NOT NULL,
    name VARCHAR(120) NOT NULL,
    prompt TEXT,
    image_url TEXT,
    local_path TEXT,
    sort_order INT DEFAULT 0,
    user_id INT,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    deleted_at VARCHAR(64),
    INDEX idx_asset_styles_asset (asset_type, asset_id, deleted_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS drama_asset_refs (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    drama_id INT NOT NULL,
    asset_type VARCHAR(16) NOT NULL,
    asset_id INT NOT NULL,
    origin VARCHAR(16) NOT NULL,
    created_at VARCHAR(64) NOT NULL,
    UNIQUE KEY uk_drama_asset (drama_id, asset_type, asset_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]

/** 官方角色主体（drama_id/user_id NULL、origin=official） */
export const officialCharacterSeeds = [
  { key: 'char-li-qingzhao', name: '李清照', role: '女主角', description: '宋代女词人，号易安居士，前期清雅婉约，后期饱经离乱，才情冠绝古今。', appearance: '二十余岁江南女子，云鬓蛾眉，肤若凝脂，身着淡青色宋制褙子，手持团扇', styling: '宋制士人女装，素雅清淡，发间一枝白玉簪', personality: '聪慧敏感、外柔内刚，言语机锋暗藏，醉后豪气外露' },
  { key: 'char-su-shi', name: '苏东坡', role: '导师', description: '北宋文坛领袖，唐宋八大家之一，屡遭贬谪而旷达自适，美食与诗词皆不辜负。', appearance: '四十岁中年文士，面容清癯，三绺长须，头戴东坡巾，身着月白深衣', styling: '宋制文人常服，竹杖芒鞋，腰间悬酒葫芦', personality: '豁达幽默，处变不惊，好交友，逢凶地亦能找出乐趣' },
  { key: 'char-xin-qiji', name: '辛弃疾', role: '男主角', description: '南宋豪放派词人兼沙场老将，青年曾率五十骑突入万军擒贼，壮志难酬白发犹战。', appearance: '五十岁老将，鬓发霜白，目光如电，身披旧甲外罩玄色大氅', styling: '南宋军戎常服，佩吴钩，案头堆兵书', personality: '豪烈沉郁，拍遍栏杆无人会的孤愤，对后辈倾囊相授' },
  { key: 'char-bai-juyi', name: '白居易', role: '配角', description: '唐代现实主义诗人，老妪能解的诗风，琵琶行写下江州夜雨的千古一叹。', appearance: '三十九岁官员，面庞圆润温和，青衫素服，神态平易如邻家先生', styling: '唐代州郡官服，常伏案改写诗稿至深夜', personality: '悲悯细腻，体察底层，温和中自有坚持' },
  { key: 'char-jiangnan-girl', name: '邻家少女·阿蘅', role: '女主角', description: '江南水乡药铺家的独女，识百草善煲汤，守着祖传小楼等一场出门远行。', appearance: '十七岁少女，双辫垂肩，杏眼梨涡，蓝布衫袖口挽起，指尖染着药草渍', styling: '民国江南平民少女装束，腕上一枚银镯', personality: '灵动好奇，嘴硬心软，把心事写进药方批注里' },
  { key: 'char-junzi-general', name: '少年将军·顾长风', role: '男主角', description: '北境军营里最年轻的统帅，战功赫赫却不通人情世故，卸下铠甲是个怕黑的青年。', appearance: '二十四岁青年，身量挺拔，剑眉薄唇，脸上有旧疤，着银甲猩红大氅', styling: '架空王朝轻甲，甲片磨旧，唯护心镜一新', personality: '沉默寡言，令行禁止，面对在意的人时笨拙得判若两人' },
  { key: 'char-ceo-domineering', name: '集团总裁·傅寒洲', role: '男主角', description: '顶级投资集团掌门人，商场上被称“没有温度的并购机器”，回国只为查清一桩旧案。', appearance: '三十二岁男子，鬓角利落，深邃凤眼，黑色三件套西装，袖扣是旧银戒改的', styling: '现代高定商务装，永远一枚不合身份的旧袖扣', personality: '克制多疑，日程精确到分钟，被看穿软肋时会恼羞成怒' },
  { key: 'char-detective-roc', name: '女探长·沈青禾', role: '女主角', description: '民国租界巡捕房唯一的女探长，验尸、痕迹、心理战样样精通，从不信“闹鬼”的结案报告。', appearance: '二十七岁女子，齐耳短发，风衣革履，腰别短枪，随身一只放大镜', styling: '民国侦探风衣装束，手套永远扣到最后一粒', personality: '冷静毒舌，对弱者有不易察觉的温柔，疑心重到失眠' },
  { key: 'char-tutor-regent', name: '帝师·谢临渊', role: '反派', description: '两朝帝师，天下读书人的领袖，垂帘之后执掌朝纲二十年，无人知晓他真正的姓氏。', appearance: '四十八岁儒臣，玉冠素袍，眉目温润如玉，笑意从不达眼底', styling: '架空王朝一品文官常服，执一柄无穗白玉如意', personality: '绵里藏针，以天下为棋盘，唯独对年少故人留了一处活门' },
  { key: 'char-witch-granny', name: '药婆·姜七', role: '配角', description: '深山寨子里的药婆，采药六十年的哑婆婆，能用药汤让人说真话，也能让人忘掉一夜。', appearance: '七十岁老妇，佝偻但眼神清亮，银发高束，背药篓挂满兽骨铃', styling: '西南山民老装，手腕层层缠着药布', personality: '不言不语，行动慈硬，以物喻人点拨主角' },
  { key: 'char-soldier-veteran', name: '老兵·石敢当', role: '配角', description: '退伍的老什长，在城门洞开了二十年茶水摊，听遍往来军报，是活的地方志。', appearance: '五十五岁汉子，络腮胡，断了两根手指，粗布短打也难掩站姿如松', styling: '旧军棍与茶挑，围裙口袋里揣着一枚磨亮的箭镞', personality: '爽利健谈，爱憎写在脸上，关键时刻比谁都靠得住' },
  { key: 'char-maid-rival', name: '丫鬟·宝儿', role: '反派', description: '府里大丫鬟，容貌不出挑却极会来事，一个眼神就能让全院子的人改口。', appearance: '二十一岁女子，圆脸细眼，打扮比二等丫鬟体面三分，指上套着小银戒', styling: '近代宅门丫鬟装束，发鬓一丝不乱', personality: '心高气短，嫉妒藏得深，作恶时手抖但嘴上不饶人' },
]

/** 官方场景主体 */
export const officialSceneSeeds = [
  { key: 'scene-rainy-inn', name: '夜雨客院', time: '夜', location: '江南古镇客栈小院', prompt: '夜晚江南古镇客栈小院，细雨檐下灯笼昏黄，天井石阶积水反光，芭蕉被雨打低', lighting: '暖灯笼光与冷雨夜色对撞，湿面高光' },
  { key: 'scene-song-market', name: '汴京街市', time: '日', location: '北宋都城汴京主街', prompt: '北宋汴京主街白日盛景，酒楼茶肆幡旗招展，商贩人流如织，木构飞檐连片', lighting: '晴日漫射天光，市井烟火气' },
  { key: 'scene-bamboo-pavilion', name: '竹林水亭', time: '晨', location: '山间竹林清泉亭', prompt: '清晨竹林水榭，薄雾贴地，泉流击石，亭柱竹影斑驳，石案上有未收的棋局', lighting: '晨光穿林成丁达尔光束' },
  { key: 'scene-palace-snow', name: '雪夜宫墙', time: '夜', location: '皇城夹道', prompt: '雪夜皇城红墙夹道，宫灯在风雪中摇曳，琉璃瓦积雪，墙根一行渐远的脚印', lighting: '宫灯橘光映雪，冷蓝夜色' },
  { key: 'scene-desert-frontier', name: '大漠孤烟', time: '昏', location: '西北边塞烽火台', prompt: '黄昏大漠边塞，残破烽火台立沙丘之巅，烽烟笔直升起，远处雪山一线', lighting: '落日熔金，长影铺沙' },
  { key: 'scene-jiangtan-mist', name: '水乡烟雨', time: '日', location: '乌镇式水巷', prompt: '白昼江南水巷，乌篷船泊在石桥下，两岸湿苔白墙黛瓦，雨丝织进河面碎纹', lighting: '雨天柔散灰光，水汽氤氲' },
  { key: 'scene-spring-hut', name: '幽涧渔舍', time: '日', location: '山涧溪畔竹舍', prompt: '山涧边竹顶渔舍，门前晒网挂椒，清溪过石，远山如黛，一叶扁舟系岸边', lighting: '午后侧天光，林木阴影青翠' },
  { key: 'scene-sea-study', name: '临海书房', time: '夜', location: '崖上书房', prompt: '现代崖上临海书房，深夜台灯下摊开的图纸与冷茶，落地窗外海浪拍崖，月光铺银', lighting: '台灯暖光与窗外冷蓝月光分区' },
]

/** 官方道具主体 */
export const officialPropSeeds = [
  { key: 'prop-moon-vase', name: '青瓷月瓶', type: '礼器', description: '前朝贡瓷，瓶身有一道烧制时留下的冰裂纹，传说对着它说话声音会被记住。', prompt: 'single product photo of a celadon moon vase, Song-style long neck, hairline ice-crack glaze, isolated on pure white background, studio lighting, no text' },
  { key: 'prop-pocket-watch', name: '旧怀表', type: '信物', description: '银壳怀表，表盖内侧刻着半个名字，停在他失踪那一刻，走时误差每天三分钟。', prompt: 'single product photo of an antique silver pocket watch, engraved half-erased name on inner lid, scratched glass, isolated on pure white background, soft studio light, no text' },
]

const isoNow = () => new Date().toISOString()

/** 官方主体种子语句：拼入 runMysqlDataSeeds 执行链（依赖迁移已加列，故必须后置） */
export const officialAssetSeedStatements: { sql: string; params: unknown[] }[] = [
  ...officialCharacterSeeds.map((s) => ({
    sql: 'INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = ?)',
    params: [s.name, s.role, s.description, s.appearance, s.styling, s.personality, 'official', s.key, 0, isoNow(), isoNow(), s.key],
  })),
  ...officialSceneSeeds.map((s) => ({
    sql: 'INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = ?)',
    params: [s.location, s.time, s.prompt, s.lighting, 'pending', 'official', s.key, isoNow(), isoNow(), s.key],
  })),
  ...officialPropSeeds.map((s) => ({
    sql: 'INSERT INTO `props` (`drama_id`, `name`, `type`, `description`, `prompt`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, ?, ?, ?, ?, NULL, ?, ?, ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `props` WHERE `official_key` = ?)',
    params: [s.name, s.type, s.description, s.prompt, 'official', s.key, isoNow(), isoNow(), s.key],
  })),
]
