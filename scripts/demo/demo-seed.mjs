const API = process.env.CAMPUSMESH_API ?? 'http://127.0.0.1:3000/api/v1'

async function json(path, init) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${JSON.stringify(data)}`)
  return data
}

async function identity(nickname) {
  return json('/auth/anonymous', { method: 'POST', body: JSON.stringify({ nickname }) })
}

const users = await Promise.all([
  identity('图书馆常驻'),
  identity('东区跑腿'),
  identity('计科小周'),
  identity('研一学姐'),
  identity('夜跑搭子')
])

const existing = await json('/wall/posts?page=1&pageSize=1')
if ((existing.total ?? 0) > 0) {
  console.log(`Wall already has ${existing.total} posts; skip seed.`)
  process.exit(0)
}

const featured = {
  tag: '树洞',
  content: '期末周图书馆三楼还有空位吗？想找一个安静角落复习，有推荐的位置吗？',
  user: 0
}
const posts = [
  { tag: '求助', content: '有同学知道教务处周末是否开放吗？需要打印成绩单，怕白跑一趟。', user: 1 },
  { tag: '闲置', content: '出一本《软件工程导论》九成新，有少量笔记，价格可刀，东区自取。', user: 2 },
  { tag: '失物', content: '在二食堂一楼捡到一张校园卡，已交到服务台，请失主尽快认领。', user: 3 },
  { tag: '其他', content: '今晚操场夜跑约人，8 点在主席台集合，配速 6 分左右。', user: 4 },
  { tag: '求助', content: '求推荐适合新手的 WebRTC 入门资料！想自己做一个小型语音聊天 demo。', user: 0 },
  { tag: '树洞', content: '第一次用 CampusMesh，匿名发帖还挺轻松；希望校园墙多一些真实有用的信息。', user: 2 },
  featured
]

const created = []
for (const p of posts) {
  const post = await json('/wall/posts', {
    method: 'POST',
    body: JSON.stringify({ tag: p.tag, content: p.content, anonId: users[p.user].anonId })
  })
  created.push(post)
}

const first = created[created.length - 1]
const comments = [
  '有，靠窗那排下午通常有空位。',
  '三楼东侧自习区比较安静。',
  '今天图书馆人会比较多，建议早点去。',
  '可以看看四楼，那边新开了自习区。',
  '我也在找位置，要不要组队？',
  '教务处周末开放时间可以在官网查到。',
  '这个帖子很实用，收藏了。'
]
for (const content of comments) {
  await json(`/wall/posts/${first.id}/comments`, {
    method: 'POST',
    body: JSON.stringify({ content, anonId: users[1].anonId })
  })
}
for (let i = 0; i < 3; i += 1) {
  await json(`/wall/posts/${first.id}/like`, {
    method: 'POST',
    body: JSON.stringify({ anonId: users[i].anonId })
  })
}
for (let i = 0; i < 2; i += 1) {
  await json(`/wall/posts/${created[1].id}/like`, {
    method: 'POST',
    body: JSON.stringify({ anonId: users[i].anonId })
  })
}

console.log(`Demo data ready: ${created.length} posts, ${comments.length} comments, likes.`)
