# 美术任务单：小奶猫 · 正面坐姿分层套件（5a 样品）

> 执行者：Codex（图像生成与编辑 + Python/PIL 后处理）
> 用途：《养猫日记本》网页版的骨骼动画。游戏会把各个部件分开旋转、移动、替换，让猫能呼吸、眨眼、抖耳、甩尾、看向手指、被摸时眯眼。
> 对应方案：`docs/plans/cat-diary-web-plan.md` 第 5 节

---

## 1. 参考图（先看这些图，风格和角色必须一致）

均位于 `/Volumes/AI作品素材/软件开发/猫游戏微信小游戏/minigame/images/`：

| 文件 | 用途 |
|---|---|
| `cat_idle.png` | **主参考**：小奶猫正面坐姿，480×480 |
| `cat_happy.png` | 开心表情参考 |
| `cat_pet.png` | 被摸时的表情参考 |
| `cat_play.png` | 兴奋或惊讶表情参考 |

角色特征（必须保留）：
- 橘色虎斑小奶猫，头圆、腿短；
- 大大的琥珀橘色眼睛，带白色高光；
- 口鼻和胸口是奶白色，身上是深一点的橘色条纹；
- 耳朵内侧粉色，脸颊有腮红；
- **画面左侧那只耳朵的耳尖有一小撮奶白色簇毛**。

## 2. 输出位置与格式

- 目录：`/Volumes/AI作品素材/软件开发/猫游戏网页版/art/rig/kitten/front/`
- 全部为 **1024×1024 的 PNG，透明背景**，每个部件一个文件，文件名见第 5 节。
- **所有部件都保持在母版里的原位**：不移动、不缩放、不裁切。把全部部件按第 5 节的层级顺序叠起来，应当和母版几乎完全重合。
- 猫水平居中（x≈512），**脚底基线在 y≈940**，猫头顶大约在 y≈160。
- 不画投影、地面、文字或背景。
- 另外输出：
  - `_master.png`：完整母版（白底和透明底各一张，分别命名为 `_master_white.png`、`_master.png`）；
  - `_composite.png`：用 Python 按层级叠出来的合成图，用来核对；
  - `_preview_parts.png`：所有部件的缩略图拼成一张总览，每张下面标上文件名。

## 3. 统一风格提示词（每次生成或编辑都要带上）

```
Soft hand-drawn storybook illustration, colored pencil and light watercolor texture,
thin warm brown outlines, pastel warm palette, gentle soft shading, cute rounded
proportions, big expressive eyes with white highlights, rosy cheek blush.
Match the reference image style exactly. Single character, centered, full body,
no ground shadow, no text, no frame.
```

角色描述：
```
A small orange tabby kitten: round head, short legs, big amber-orange eyes with white
highlights, cream-white muzzle and chest, darker orange stripes, pink inner ears,
a small cream fluffy tuft on the tip of the ear on the viewer's left side.
```

## 4. 步骤

### 第 1 步：画母版
以 `cat_idle.png` 为参考图，生成 1024×1024 的母版：

```
[风格提示词] [角色描述]
Front view, sitting upright, facing the viewer, ears up, eyes open looking straight ahead,
mouth closed in a small "ω" smile, both front paws side by side on the ground,
front legs clearly separated from the body outline,
tail resting on the ground beside the body on the viewer's right side, curving outward,
NOT wrapped around the front paws, with a visible gap between tail and paws.
Plain pure white background. Feet baseline near the bottom (y≈940 of 1024), centered.
```

和参考图的区别只有两点：**尾巴不能绕到前爪前面**，**两条前腿的轮廓要和身体分得开**。其他方面越像参考图越好。

### 第 2 步：拆部件，补画被遮住的部分
对每个部件，以母版为输入做图像编辑：只保留这个部件，其余全部抹成透明，**并把原本被遮住的部分补画完整**，最后输出透明背景的 PNG，部件留在原位。通用编辑提示词：

```
Using this exact image, keep ONLY the [部件说明], erase everything else to full transparency.
Complete any part of it that was hidden behind other body parts, continuing the same fur
color, stripes, outline and texture seamlessly. Do not move, resize or redraw it in a
different position. Transparent background.
```

如果图像编辑做不到保持原位：
- 可以先用 Python 从母版里大致抠出这个区域作为蒙版，再只对需要补画的边缘做局部重绘；
- 或者最后用 Python 把部件和母版做对齐（比较重叠区域，计算偏移量）并平移回原位。
- **无论用哪种办法，最终文件都必须在原位。**

### 第 3 步：画表情变体
在母版上**只框选眼睛或嘴巴的区域**做局部重绘，眼睛的位置和大小保持不变，再按第 2 步拆出来。

### 第 4 步：自查（用 Python）
1. 把所有默认部件（第 5 节里标★的）按层级叠成 `_composite.png`，和 `_master.png` 对比：每个像素的 alpha 差异，超过阈值的区域不能大于 2%。如果不合格，修好再交。
2. 每个部件分别绕它的关节转动 ±15°，叠图后检查有没有露出空洞。这一步检查的是第 2 步的补画够不够。
3. 检查透明边缘没有白边（半透明像素的 RGB 不能接近白色）。

## 5. 部件清单与层级（从最底层到最上层）

★ = 默认显示的部件（用来叠合成图）；其余是替换用的变体。

| 层级 | 文件名 | 内容 | 补画要求 |
|---|---|---|---|
| 1 | `tail_1.png` ★ | 尾巴第 1 段（根部，约占全长 1/4） | 根部伸进身体侧面约 30px |
| 2 | `tail_2.png` ★ | 尾巴第 2 段 | 两端各和相邻段重叠约 20px，接缝处颜色和条纹连续 |
| 3 | `tail_3.png` ★ | 尾巴第 3 段 | 同上 |
| 4 | `tail_4.png` ★ | 尾巴第 4 段（尾尖） | 同上 |
| 5 | `body.png` ★ | 躯干、后腿和臀部、胸前奶白毛 | **补全被头挡住的脖子和肩膀**，向上一直画到头的中部高度；不含前腿 |
| 6 | `leg_front_L.png` ★ | 画面左侧的前腿，含爪子 | 上端伸进身体约 20%（腿长的 1/5），补画完整 |
| 7 | `leg_front_R.png` ★ | 画面右侧的前腿，含爪子 | 同上 |
| 8 | `ear_L.png` ★ | 画面左侧的耳朵（**带奶白簇毛**），含内侧粉色 | 耳根向下伸进头部约 25px |
| 9 | `ear_R.png` ★ | 画面右侧的耳朵 | 同上 |
| 10 | `head.png` ★ | 头的底图：脸型、额头花纹、口鼻白毛、鼻子、腮红 | **不含**耳朵、眼睛、嘴、胡须。眼睛和嘴的位置画成脸部皮毛的底色；补全被耳朵挡住的头顶边缘 |
| 11 | `eye_open_L.png` ★ / `eye_open_R.png` ★ | 正常睁眼，含高光和眼线 | — |
| 11 | `eye_happy_L.png` / `eye_happy_R.png` | 开心眯成 ^ 形 | 参考 `cat_happy.png` |
| 11 | `eye_closed_L.png` / `eye_closed_R.png` | 闭眼细线，放松 | 用于眨眼、被摸 |
| 11 | `eye_wide_L.png` / `eye_wide_R.png` | 惊讶，瞳孔放大，兴奋 | 参考 `cat_play.png` |
| 12 | `mouth_smile.png` ★ | 闭嘴 ω 形微笑 | — |
| 12 | `mouth_open.png` | 张嘴喵叫或咀嚼，能看到一点粉色舌头 | — |
| 12 | `mouth_tongue.png` | 伸出一点舌头舔嘴，满足的样子 | — |
| 13 | `whisker_L.png` ★ / `whisker_R.png` ★ | 左右两侧的胡须 | — |

所有眼睛变体的中心位置必须和 `eye_open` 一致，所有嘴巴变体的中心位置必须和 `mouth_smile` 一致。

各变体的局部重绘提示词：
- `eye_happy`：`eyes closed happily in upward curved ^ shapes, same position and size as the original eyes`
- `eye_closed`：`eyes gently closed as thin relaxed curved lines, same position`
- `eye_wide`：`eyes wide open with enlarged round pupils, excited and alert, same position`
- `mouth_open`：`mouth open in a small cute meow, tiny pink tongue visible, same position`
- `mouth_tongue`：`small pink tongue sticking out slightly licking the lips, content expression, same position`

## 6. 交付核对清单

- [ ] 目录下有 23 个部件 PNG，加上 `_master.png`、`_master_white.png`、`_composite.png`、`_preview_parts.png`。
- [ ] 全部是 1024×1024、透明背景、部件在原位。
- [ ] `_composite.png` 和母版的差异不超过 2%。
- [ ] 部件转动 ±15° 后不露出空洞。
- [ ] 透明边缘没有白边。
- [ ] 和 `cat_idle.png` 放在一起看，像同一只猫：花纹、簇毛位置、眼睛颜色、线条都一致。
- [ ] 最后附一段说明：用了哪些工具和步骤，哪些部件是靠对齐脚本放回原位的，有哪些已知的瑕疵。
