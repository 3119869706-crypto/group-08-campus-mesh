let raw = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  raw += chunk
})
process.stdin.on('end', () => {
  const payload = JSON.parse(raw)
  const text = '中 国 古 代 经 济 史\n(W7303)\n陈 金 凤 #1 班'
  process.stdout.write(JSON.stringify({ results: payload.cells.map(() => text) }))
})
