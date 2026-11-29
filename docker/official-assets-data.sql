-- Drama Mill — U2 官方主体资产库种子（22 条：角色 12 + 场景 8 + 道具 2）
-- 幂等：official_key WHERE NOT EXISTS，重跑不覆盖管理员编辑
-- 注意：需先建表并具备 origin/official_key 列（01-init.sql 已含）

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '李清照', '女主角', '宋代女词人，号易安居士，前期清雅婉约，后期饱经离乱，才情冠绝古今。', '二十余岁江南女子，云鬓蛾眉，肤若凝脂，身着淡青色宋制褙子，手持团扇', '宋制士人女装，素雅清淡，发间一枝白玉簪', '聪慧敏感、外柔内刚，言语机锋暗藏，醉后豪气外露', NULL, 'official', 'char-li-qingzhao', 0, '2026-11-26T15:49:07.966Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-li-qingzhao');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '苏东坡', '导师', '北宋文坛领袖，唐宋八大家之一，屡遭贬谪而旷达自适，美食与诗词皆不辜负。', '四十岁中年文士，面容清癯，三绺长须，头戴东坡巾，身着月白深衣', '宋制文人常服，竹杖芒鞋，腰间悬酒葫芦', '豁达幽默，处变不惊，好交友，逢凶地亦能找出乐趣', NULL, 'official', 'char-su-shi', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-su-shi');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '辛弃疾', '男主角', '南宋豪放派词人兼沙场老将，青年曾率五十骑突入万军擒贼，壮志难酬白发犹战。', '五十岁老将，鬓发霜白，目光如电，身披旧甲外罩玄色大氅', '南宋军戎常服，佩吴钩，案头堆兵书', '豪烈沉郁，拍遍栏杆无人会的孤愤，对后辈倾囊相授', NULL, 'official', 'char-xin-qiji', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-xin-qiji');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '白居易', '配角', '唐代现实主义诗人，老妪能解的诗风，琵琶行写下江州夜雨的千古一叹。', '三十九岁官员，面庞圆润温和，青衫素服，神态平易如邻家先生', '唐代州郡官服，常伏案改写诗稿至深夜', '悲悯细腻，体察底层，温和中自有坚持', NULL, 'official', 'char-bai-juyi', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-bai-juyi');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '邻家少女·阿蘅', '女主角', '江南水乡药铺家的独女，识百草善煲汤，守着祖传小楼等一场出门远行。', '十七岁少女，双辫垂肩，杏眼梨涡，蓝布衫袖口挽起，指尖染着药草渍', '民国江南平民少女装束，腕上一枚银镯', '灵动好奇，嘴硬心软，把心事写进药方批注里', NULL, 'official', 'char-jiangnan-girl', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-jiangnan-girl');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '少年将军·顾长风', '男主角', '北境军营里最年轻的统帅，战功赫赫却不通人情世故，卸下铠甲是个怕黑的青年。', '二十四岁青年，身量挺拔，剑眉薄唇，脸上有旧疤，着银甲猩红大氅', '架空王朝轻甲，甲片磨旧，唯护心镜一新', '沉默寡言，令行禁止，面对在意的人时笨拙得判若两人', NULL, 'official', 'char-junzi-general', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-junzi-general');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '集团总裁·傅寒洲', '男主角', '顶级投资集团掌门人，商场上被称“没有温度的并购机器”，回国只为查清一桩旧案。', '三十二岁男子，鬓角利落，深邃凤眼，黑色三件套西装，袖扣是旧银戒改的', '现代高定商务装，永远一枚不合身份的旧袖扣', '克制多疑，日程精确到分钟，被看穿软肋时会恼羞成怒', NULL, 'official', 'char-ceo-domineering', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-ceo-domineering');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '女探长·沈青禾', '女主角', '民国租界巡捕房唯一的女探长，验尸、痕迹、心理战样样精通，从不信“闹鬼”的结案报告。', '二十七岁女子，齐耳短发，风衣革履，腰别短枪，随身一只放大镜', '民国侦探风衣装束，手套永远扣到最后一粒', '冷静毒舌，对弱者有不易察觉的温柔，疑心重到失眠', NULL, 'official', 'char-detective-roc', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-detective-roc');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '帝师·谢临渊', '反派', '两朝帝师，天下读书人的领袖，垂帘之后执掌朝纲二十年，无人知晓他真正的姓氏。', '四十八岁儒臣，玉冠素袍，眉目温润如玉，笑意从不达眼底', '架空王朝一品文官常服，执一柄无穗白玉如意', '绵里藏针，以天下为棋盘，唯独对年少故人留了一处活门', NULL, 'official', 'char-tutor-regent', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-tutor-regent');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '药婆·姜七', '配角', '深山寨子里的药婆，采药六十年的哑婆婆，能用药汤让人说真话，也能让人忘掉一夜。', '七十岁老妇，佝偻但眼神清亮，银发高束，背药篓挂满兽骨铃', '西南山民老装，手腕层层缠着药布', '不言不语，行动慈硬，以物喻人点拨主角', NULL, 'official', 'char-witch-granny', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-witch-granny');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '老兵·石敢当', '配角', '退伍的老什长，在城门洞开了二十年茶水摊，听遍往来军报，是活的地方志。', '五十五岁汉子，络腮胡，断了两根手指，粗布短打也难掩站姿如松', '旧军棍与茶挑，围裙口袋里揣着一枚磨亮的箭镞', '爽利健谈，爱憎写在脸上，关键时刻比谁都靠得住', NULL, 'official', 'char-soldier-veteran', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-soldier-veteran');

INSERT INTO `characters` (`drama_id`, `name`, `role`, `description`, `appearance`, `styling`, `personality`, `user_id`, `origin`, `official_key`, `sort_order`, `created_at`, `updated_at`) SELECT NULL, '丫鬟·宝儿', '反派', '府里大丫鬟，容貌不出挑却极会来事，一个眼神就能让全院子的人改口。', '二十一岁女子，圆脸细眼，打扮比二等丫鬟体面三分，指上套着小银戒', '近代宅门丫鬟装束，发鬓一丝不乱', '心高气短，嫉妒藏得深，作恶时手抖但嘴上不饶人', NULL, 'official', 'char-maid-rival', 0, '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `characters` WHERE `official_key` = 'char-maid-rival');

INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '江南古镇客栈小院', '夜', '夜晚江南古镇客栈小院，细雨檐下灯笼昏黄，天井石阶积水反光，芭蕉被雨打低', '暖灯笼光与冷雨夜色对撞，湿面高光', 'pending', NULL, 'official', 'scene-rainy-inn', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = 'scene-rainy-inn');

INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '北宋都城汴京主街', '日', '北宋汴京主街白日盛景，酒楼茶肆幡旗招展，商贩人流如织，木构飞檐连片', '晴日漫射天光，市井烟火气', 'pending', NULL, 'official', 'scene-song-market', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = 'scene-song-market');

INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '山间竹林清泉亭', '晨', '清晨竹林水榭，薄雾贴地，泉流击石，亭柱竹影斑驳，石案上有未收的棋局', '晨光穿林成丁达尔光束', 'pending', NULL, 'official', 'scene-bamboo-pavilion', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = 'scene-bamboo-pavilion');

INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '皇城夹道', '夜', '雪夜皇城红墙夹道，宫灯在风雪中摇曳，琉璃瓦积雪，墙根一行渐远的脚印', '宫灯橘光映雪，冷蓝夜色', 'pending', NULL, 'official', 'scene-palace-snow', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = 'scene-palace-snow');

INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '西北边塞烽火台', '昏', '黄昏大漠边塞，残破烽火台立沙丘之巅，烽烟笔直升起，远处雪山一线', '落日熔金，长影铺沙', 'pending', NULL, 'official', 'scene-desert-frontier', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = 'scene-desert-frontier');

INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '乌镇式水巷', '日', '白昼江南水巷，乌篷船泊在石桥下，两岸湿苔白墙黛瓦，雨丝织进河面碎纹', '雨天柔散灰光，水汽氤氲', 'pending', NULL, 'official', 'scene-jiangtan-mist', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = 'scene-jiangtan-mist');

INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '山涧溪畔竹舍', '日', '山涧边竹顶渔舍，门前晒网挂椒，清溪过石，远山如黛，一叶扁舟系岸边', '午后侧天光，林木阴影青翠', 'pending', NULL, 'official', 'scene-spring-hut', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = 'scene-spring-hut');

INSERT INTO `scenes` (`drama_id`, `location`, `time`, `prompt`, `lighting`, `status`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '崖上书房', '夜', '现代崖上临海书房，深夜台灯下摊开的图纸与冷茶，落地窗外海浪拍崖，月光铺银', '台灯暖光与窗外冷蓝月光分区', 'pending', NULL, 'official', 'scene-sea-study', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `scenes` WHERE `official_key` = 'scene-sea-study');

INSERT INTO `props` (`drama_id`, `name`, `type`, `description`, `prompt`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '青瓷月瓶', '礼器', '前朝贡瓷，瓶身有一道烧制时留下的冰裂纹，传说对着它说话声音会被记住。', 'single product photo of a celadon moon vase, Song-style long neck, hairline ice-crack glaze, isolated on pure white background, studio lighting, no text', NULL, 'official', 'prop-moon-vase', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `props` WHERE `official_key` = 'prop-moon-vase');

INSERT INTO `props` (`drama_id`, `name`, `type`, `description`, `prompt`, `user_id`, `origin`, `official_key`, `created_at`, `updated_at`) SELECT NULL, '旧怀表', '信物', '银壳怀表，表盖内侧刻着半个名字，停在他失踪那一刻，走时误差每天三分钟。', 'single product photo of an antique silver pocket watch, engraved half-erased name on inner lid, scratched glass, isolated on pure white background, soft studio light, no text', NULL, 'official', 'prop-pocket-watch', '2026-11-26T15:49:07.971Z', '2026-11-26T15:49:07.971Z'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `props` WHERE `official_key` = 'prop-pocket-watch');
