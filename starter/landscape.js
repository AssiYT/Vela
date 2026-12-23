// The lake is painted once, then redrawn only when the viewport changes.
;(() => {
  const canvas = document.querySelector('#landscape')
  const g = canvas.getContext('2d', { alpha: false })
  const H = 760
  let W, seed, pending
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const between = (lo, hi) => lo + (hi - lo) * rand()
  function stops(gradient, colors) {
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color))
    return gradient
  }
  const vertical = (top, bottom, ...colors) => stops(g.createLinearGradient(0, top, 0, bottom), colors)
  function disc(x, y, radius, color) {
    g.fillStyle = color
    g.beginPath()
    g.arc(x, y, radius, 0, Math.PI * 2)
    g.fill()
  }
  function glow(x, y, radius, ...colors) {
    disc(x, y, radius, stops(g.createRadialGradient(x, y, 0, x, y, radius), colors))
  }
  function noise() {
    const table = Array.from({ length: 1024 }, () => rand() - .5)
    return x => {
      const i = Math.floor(x), t = x - i
      return table[i & 1023] * (1 - t) + table[(i + 1) & 1023] * t
    }
  }

  function sky(sx, sy, radius) {
    g.fillStyle = vertical(0, H * .745, '#302d64', '#575296', '#8e79b9', '#c693c4', '#faabaf', '#ffd49e')
    g.fillRect(0, 0, W, H)
    glow(sx, sy, 233, '#ffd89f', '#ffbc9488', '#ff987800')
    glow(W * .48, 262, 318, '#65569e8c', '#574b9700')

    // Stars, a few brighter glints and a meteor.
    for (let i = 0; i < W * .55; i++) {
      const x = rand() * W, y = rand() * 368
      const r = between(.26, .86)
      g.globalAlpha = between(.4, 1) * (1 - y / 391)
      disc(x, y, r, '#fff7ed')
      if (i % 12 === 0) {
        glow(x, y, 5, '#fffdf89e', '#e7dcff00')
        g.fillStyle = '#fffaedcc'
        g.fillRect(x - .35, y - 2.7, .7, 5.4)
        g.fillRect(x - 1.8, y - .3, 3.6, .6)
      }
    }
    g.globalAlpha = 1
    const mx = W * .72
    g.strokeStyle = stops(g.createLinearGradient(mx, 112, mx + 63, 76), ['#fff8edbb','#ffeaed00'])
    g.beginPath()
    g.moveTo(mx, 112)
    g.lineTo(mx + 63, 76)
    g.stroke()
    disc(mx, 112, 1, '#fff7db')

    // Long fragments of cloud whose ragged edges catch the last light.
    const n = noise()
    for (let i = 0; i < 78; i++) {
      const x = rand() * W, y = between(255, 534)
      const size = between(15, 128), weight = between(.3, 3.6)
      const angle = between(-.09, .09)
      g.globalAlpha = between(.08, .38) * (y - 255) / 279
      g.fillStyle = i % 4 ? '#ffdcc8' : '#f288a3'
      g.beginPath()
      g.moveTo(x - size, y - size * angle)
      for (let u = -size; u <= size; u += 1.4) {
        const thickness = (1 - (u / size) ** 2) * weight
        const edge = n((x + u) / 19 + i) * 2 + n(u / 4) + n(u) * .5
        g.lineTo(x + u, y + u * angle - thickness * (1 + edge))
      }
      g.lineTo(x + size, y + size * angle)
      g.fill()
    }
    g.globalAlpha = 1
    glow(sx, sy, radius * 2.4, '#fff7cd', '#ffdb9899', '#ffba9000')
    disc(sx, sy, radius, vertical(sy - radius, sy + radius, '#fffce8', '#ffebbf'))
  }

  // Jagged silhouettes in layers of increasingly cool haze.
  function ridge(points, color, roughness, trees = 0) {
    const n = noise(), profile = []
    let segment = 0
    g.beginPath()
    g.moveTo(0, H)
    for (let x = 0; x <= W; x++) {
      if (x / W > points[segment + 1][0]) segment++
      const [a, ay] = points[segment], [b, by] = points[segment + 1]
      const slope = ay + (by - ay) * (x / W - a) / (b - a)
      const crags = n(x / 32) * 16 + n(x / 11) * 9 + n(x / 4) * 4 + n(x) * 2
      const y = H * slope + crags * roughness
      g.lineTo(x, y)
      profile.push(y)
    }
    g.lineTo(W, H)
    g.fillStyle = color
    g.fill()
    if (trees) {
      for (let x = 0; x < W; x += 2) {
        const h = Math.min(trees, (H * .77 - profile[x]) * .21) * between(.4, 1.2)
        if (h > 2) pine(x, profile[x] + 1, h, color)
      }
    }
    return profile
  }

  function pine(x, y, h, color) {
    const width = h * between(.09, .2), lean = h * between(-.052, .052)
    const tiers = Math.min(32, Math.ceil(h / 5) + 3)
    g.fillStyle = color
    g.beginPath()
    for (const sign of [-1, 1]) {
      g.moveTo(x + lean, y - h)
      for (let i = 1; i <= tiers; i++) {
        const t = i / (tiers + 1), trunk = x + lean * (1 - t)
        const spread = sign * width * between(.53, 1.16) * t ** .74
        const tip = y - h + t * h * .99
        g.lineTo(trunk + spread * .32, tip - h * .053)
        g.lineTo(trunk + spread * .8, tip - h * .025)
        g.lineTo(trunk + spread * .75, tip - h * .044)
        g.lineTo(trunk + spread, tip)
        g.lineTo(trunk + spread * .42, tip - h * .009)
      }
      g.lineTo(x, y)
    }
    g.fill()
  }

  function lake(sx, line, radius) {
    // Distort a copy of the shore one horizontal band at a time.
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    copy.getContext('2d').drawImage(canvas, 0, 0)
    const scale = copy.height / H
    for (let y = 0; y < H - line; y++) {
      const wave = .8 + y * .065
      const shift = between(-wave, wave)
      g.drawImage(copy, 0, (line - y * .9 - rand() * wave - 1) * scale, copy.width, scale * 1.5,
        shift - wave, line + y, W + wave * 2, 1.25)
    }
    g.fillStyle = vertical(line, H, '#ffb9ae29', '#665a9ca8', '#251e4baa')
    g.fillRect(0, line, W, H - line)
    for (let i = 0; i < W * 2; i++) {
      const y = between(line, H)
      g.fillStyle = i % 3 ? '#f6c2dd40' : '#3f396943'
      g.fillRect(rand() * W, y, between(2, 22), between(.2, 1.1))
    }
    for (let i = 0; i < 480; i++) {
      const t = rand(), x = sx + (rand() - rand()) * radius * (1 + t * 1.2)
      g.fillStyle = i % 3 ? '#ffe8adac' : '#ffba927a'
      g.globalAlpha = (1 - t) * .87
      g.fillRect(x - 4, line + t * 116, between(3, 17), between(.4, 1.5))
    }
    g.globalAlpha = 1
  }

  function draw() {
    if (!canvas.clientWidth || !canvas.clientHeight) return
    const scale = Math.min(2, Math.max(1.3, window.devicePixelRatio || 1), 2500 / Math.max(canvas.clientWidth, canvas.clientHeight))
    canvas.width = canvas.clientWidth * scale
    canvas.height = canvas.clientHeight * scale
    W = Math.round(H * canvas.width / canvas.height)
    g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0)
    seed = 43
    const sx = W * .681, sy = H * .636, radius = Math.min(32, W * .052)
    sky(sx, sy, radius)
    ridge([[0,.64],[.19,.715],[.42,.621],[.5,.666],[.545,.659],[.63,.697],[.73,.695],[.85,.606],[1,.65]], '#d48ea9', .76)
    ridge([[0,.56],[.28,.701],[.385,.676],[.414,.69],[.478,.673],[.54,.712],[.62,.724],[.73,.698],[.765,.703],[.878,.631],[1,.59]], '#aa7dae', .83)
    ridge([[0,.53],[.19,.625],[.25,.618],[.45,.738],[.58,.728],[.663,.751],[.79,.673],[.81,.68],[.93,.58],[1,.56]], '#856aa5', .85)
    ridge([[0,.52],[.095,.59],[.195,.632],[.25,.69],[.325,.7],[.48,.748],[.615,.767],[.747,.742],[.86,.68],[1,.61]], vertical(421,595,'#58477e','#7664a0'), .67, 6)
    ridge([[0,.586],[.11,.665],[.25,.71],[.372,.753],[.52,.782],[.65,.783],[.812,.74],[.897,.7],[1,.632]], vertical(465,580,'#443669','#584a83'), .65, 12)
    glow(sx, sy, 139, '#ffd9a038', '#ffb68400')
    lake(sx, Math.round(H * .766), radius)

    // Slopes and the two pine stands framing the inlet.
    for (let k = 0; k < 2; k++) {
      const color = k ? '#171633' : '#302858'
      const edge = k
        ? [[0,.82],[.19,.947],[.265,.946],[.465,1.05],[.6,1.083],[.81,.98],[1,.824]]
        : [[0,.737],[.135,.783],[.22,.845],[.32,.851],[.455,.99],[.65,1.056],[.77,.91],[.95,.79],[1,.749]]
      const profile = ridge(edge, color, .65)
      for (let x = 0; x < W; x += 3) {
        const distance = Math.min(1, Math.abs(x / W - .56) * 2)
        const h = between(12, k ? 156 : 74) * distance ** 1.36
        if (h > 5) pine(x, profile[x] + 5, h, color)
      }
      if (k) {
        for (const [at, height] of [[.06,180],[.125,132],[.214,96],[.275,63],[.39,49],[.74,62],[.82,89],[.933,161],[.99,119]]) {
          const x = Math.round(at * W)
          pine(x, profile[x] + 5, height, color)
        }
      }
    }
    g.fillStyle = vertical(620, H, '#100f2a00', '#100f2ad9')
    g.fillRect(0, 620, W, H - 620)
    const grain = document.createElement('canvas')
    grain.width = grain.height = 192
    const brush = grain.getContext('2d'), data = brush.createImageData(192, 192)
    for (let i = 0; i < data.data.length; i += 4) {
      data.data[i] = data.data[i + 1] = data.data[i + 2] = rand() * 255
      data.data[i + 3] = 12
    }
    brush.putImageData(data, 0, 0)
    g.fillStyle = g.createPattern(grain, 'repeat')
    g.fillRect(0, 0, W, H)
  }
  draw()
  window.addEventListener('resize', () => {
    clearTimeout(pending)
    pending = setTimeout(draw, 120)
  })
})()
