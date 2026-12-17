import { expect, test } from '@playwright/test'

test('P2P 私聊：双浏览器创建房间并互发消息', async ({ browser }) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()

  await pageA.goto('/chat')
  await pageA.getByRole('button', { name: '创建房间', exact: true }).click()
  const roomHeading = pageA.locator('.room-meta h2')
  await expect(roomHeading).toContainText('房间')
  const roomText = await roomHeading.innerText()
  const metaText = await pageA.locator('.room-meta .muted').first().innerText()
  const roomId = roomText.match(/\d{6}/)?.[0]
  const passcode = metaText.match(/口令\s+(\d{4})/)?.[1]
  expect(roomId).toBeTruthy()
  expect(passcode).toBeTruthy()

  await pageB.goto('/chat')
  await pageB.getByPlaceholder('6 位数字').fill(roomId!)
  await pageB.getByPlaceholder('4 位数字').fill(passcode!)
  await pageB.getByRole('button', { name: '加入房间', exact: true }).click()
  await expect(pageB.locator('.msg-input')).toBeEnabled({ timeout: 30_000 })

  await pageA.locator('.msg-input').fill('hello from A')
  await pageA.getByRole('button', { name: '发送', exact: true }).click()
  await expect(pageB.locator('.msg-list .bubble-text', { hasText: 'hello from A' })).toBeVisible({
    timeout: 20_000
  })

  await pageB.locator('.msg-input').fill('hello from B')
  await pageB.getByRole('button', { name: '发送', exact: true }).click()
  await expect(pageA.locator('.msg-list .bubble-text', { hasText: 'hello from B' })).toBeVisible({
    timeout: 20_000
  })

  await ctxA.close()
  await ctxB.close()
})
