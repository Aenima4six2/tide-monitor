import { test, expect } from './support/test.ts';

test('recovers an open tab whose Spatial View bundle is no longer available', async ({
  page,
  request,
}) => {
  expect((await request.get('/assets/SpacialView-missing0.js')).status()).toBe(404);
  await page.route('**/assets/SpacialView-*.js', route => route.fulfill({ status: 404 }));
  await page.goto('/#spacial');
  const reload = page.getByRole('button', { name: 'Reload Spacial View' });
  await expect(reload).toBeVisible();
  await page.unroute('**/assets/SpacialView-*.js');
  await reload.click();
  await expect(page.getByRole('img', { name: /Interactive 3D Earth/ })).toBeVisible();
});

test('replaying the same local minute on another day preserves the solar field and hides an occluded pin', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const { clearRect, arc } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.matches('.orbital-stage canvas')) this.canvas.dataset.pin = 'hidden';
      clearRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.arc = function (...args) {
      if (this.canvas.matches('.orbital-stage canvas') && args[2] === 7) {
        this.canvas.dataset.pin = 'visible';
      }
      arc.apply(this, args);
    };
  });
  const profiles = [];
  for (const opened of ['2026-11-26T16:21:00Z', '2026-11-27T04:21:00Z']) {
    await page.clock.setFixedTime(new Date(opened));
    await page.goto('/?opened=' + Date.parse(opened) + '#spacial');
    await page.getByRole('button', { name: 'Choose time' }).click();
    await page.getByLabel(/Date and time/).fill('2026-11-26T11:21');
    await page.getByRole('button', { name: 'Show this time' }).click();
    await expect(page.getByRole('slider', { name: 'Scene time' })).toHaveValue(
      String(Date.parse('2026-11-26T16:21:00Z')),
    );
    await page.getByRole('button', { name: 'Sun only' }).click();
    const canvas = page.locator('.orbital-stage canvas');
    if (profiles.length) {
      // The camera initially looks down from north of this station. Lower it
      // toward the equator to place the historical station fully out of sight.
      for (let i = 0; i < 5; i++) await canvas.press('ArrowDown');
      await expect(page.locator('.station-callout')).toContainText('Far side');
      await expect(canvas).toHaveAttribute('data-pin', 'hidden');
    }
    await page.getByRole('button', { name: 'Face station' }).click();
    await expect(canvas).toHaveAttribute('data-pin', 'visible');
    profiles.push(await page.locator('.latitude-profile polyline').getAttribute('points'));
  }
  expect(profiles[0]).toBeTruthy();
  expect(profiles[1]).toEqual(profiles[0]);
});

test('opens the live orbital scene and keeps the selected gauge attached during time lapse', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Spacial View' }).click();
  await expect(page).toHaveURL(/#spacial$/);
  const globe = page.getByRole('img', { name: /Interactive 3D Earth/ });
  await expect(globe).toBeVisible();
  const station = page.locator('.station-callout');
  await expect(station).toContainText('TST01');
  await expect(station).toContainText('ft MHHW');
  await expect(station).toContainText('Near side');
  await globe.focus();
  // Lower the camera so turning through half a rotation can hide a northern station.
  for (let i = 0; i < 6; i++) await globe.press('ArrowDown');
  for (let i = 0; i < 20; i++) await globe.press('ArrowRight');
  await expect(station).toContainText('Far side');
  await page.getByRole('button', { name: 'Face station' }).click();
  await expect(station).toContainText('Near side');
  const resetZoom = page.getByRole('button', { name: 'Reset zoom' });
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(resetZoom).toHaveText('125%');
  await globe.press('-');
  await expect(resetZoom).toHaveText('100%');
  await globe.dispatchEvent('wheel', { deltaY: -120, cancelable: true });
  await expect(resetZoom).not.toHaveText('100%');
  await resetZoom.click();
  await expect(resetZoom).toHaveText('100%');
  await page.getByRole('checkbox', { name: 'Show tidal bulges' }).uncheck();
  await page.getByRole('button', { name: 'Time lapse' }).click();
  await expect(page.locator('.orbit-time')).toContainText('1 hour per second');
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.locator('.orbit-time')).not.toContainText('hour per second');
  await expect(page.getByRole('heading', { name: 'Spacial View' })).toBeVisible();
});

test('station card follows archived, forecast, and live scene times', async ({ page }) => {
  const hour = 3_600_000;
  const now = Date.now();
  await page.route('**/api/dashboard', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.local.feeds.mouth.state = 'current';
    data.local.levels.mouth = [
      { t: now - hour, v: 0.4 },
      { t: now - 60000, v: 0.8 },
    ];
    data.local.forecast = Array.from({ length: 13 }, (_, i) => ({
      t: now + (i * hour) / 4,
      v: 1 + i / 4,
      low: 0.8 + i / 4,
      high: 1.2 + i / 4,
    }));
    data.local.tides = [
      { t: now + hour / 2, v: 2.15, type: 'H' },
      { t: now + 6 * hour, v: -0.3, type: 'L' },
    ];
    await route.fulfill({ response, json: data });
  });
  await page.goto('/#spacial');
  const card = page.locator('.station-callout');
  await expect(card).toContainText('Live observation');
  const outlook = page.getByRole('region', { name: 'Tide forecast' });
  await expect(outlook).toContainText('Highest modeled level');
  await expect(outlook.getByRole('button', { name: /High tide 2\.15 ft/ })).toBeVisible();
  await expect(card.locator('.orbit-level')).toContainText('0.80');
  await expect(card).toContainText('Next predicted high');
  await page.getByRole('button', { name: 'Forward one hour' }).click();
  await expect(card).toContainText('Creek gauge forecast');
  await expect(card.locator('.orbit-level')).toContainText('2.00');
  await expect(card).toContainText('Next predicted low');
  await expect(card).toContainText('Forecast range');
  await page.getByRole('button', { name: 'Choose time' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Date and time/).fill('2024-05-15T12:00');
  await dialog.getByRole('button', { name: 'Show this time' }).click();
  await expect(card).toContainText('Historical observation');
  await expect(card.locator('.orbit-level')).toContainText('0.75');
  await expect(card).toContainText('2024');
  await expect(card).not.toContainText('Next predicted high');
  await page.getByRole('button', { name: 'Time lapse' }).click();
  await expect(page.locator('.orbit-time')).toContainText('2024');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(card.locator('.orbit-level')).toContainText('0.80');
  await expect(card).toContainText('Next predicted high');
});

test('fills missing tide predictions without changing an archived scene date', async ({ page }) => {
  await page.clock.install();
  const date = '2024-05-15';
  const day = Date.parse(date + 'T00:00:00Z');
  const selected = day + 16 * 3_600_000;
  let requests = 0;
  await page.route('**/api/scene-day?**', async route => {
    if (new URL(route.request().url()).searchParams.get('date') !== date) {
      await route.continue();
      return;
    }
    requests++;
    await route.fulfill({
      json: {
        site: 'local-TST01',
        day,
        observed: [{ t: selected, v: 0.75 }],
        astronomical: [],
        tides: requests === 1 ? [] : [{ t: selected + 3_600_000, v: 2, type: 'H' }],
        retry: requests === 1,
      },
    });
  });
  await page.goto('/#spacial');
  await page.getByRole('button', { name: 'Choose time' }).click();
  await page.getByLabel(/Date and time/).fill(date + 'T12:00');
  await page.getByRole('button', { name: 'Show this time' }).click();
  const card = page.locator('.station-callout');
  await expect(card).toContainText('Historical observation');
  await expect(card).toContainText('No tide event available');
  await page.clock.fastForward(15 * 60_000);
  await expect(card).toContainText('Next predicted high');
  await expect(page.getByRole('slider', { name: 'Scene time' })).toHaveValue(String(selected));
  expect(requests).toBe(2);
});

test('scene clock stops at its bounds and station bulge stays oriented while orbiting', async ({
  page,
}) => {
  await page.goto('/#spacial');
  await page.getByRole('button', { name: 'Moon + Sun' }).click();
  const slider = page.getByRole('slider', { name: 'Scene time' });
  const back = page.getByRole('button', { name: 'Back one hour' });
  const forward = page.getByRole('button', { name: 'Forward one hour' });
  const play = page.getByRole('button', { name: 'Time lapse' });
  const min = (await slider.getAttribute('min'))!,
    max = (await slider.getAttribute('max'))!;
  await slider.press('Home');
  await expect(slider).toHaveValue(min);
  await expect(back).toBeDisabled();
  const profile = page.locator('.latitude-profile polyline');
  const initial = await profile.getAttribute('points');
  await page.getByRole('img', { name: /Interactive 3D Earth/ }).press('ArrowLeft');
  await expect(profile).toHaveAttribute('points', initial!);
  await forward.click();
  await expect(profile).not.toHaveAttribute('points', initial!);
  const combined = await profile.getAttribute('points');
  await page.getByRole('button', { name: 'Sun only' }).click();
  await expect(profile).not.toHaveAttribute('points', combined!);
  await page.getByRole('button', { name: 'Moon + Sun' }).click();
  await expect(profile).toHaveAttribute('points', combined!);
  await slider.press('End');
  await expect(slider).toHaveValue(max);
  await expect(forward).toBeDisabled();
  await expect(play).toBeDisabled();
  await slider.press('ArrowLeft');
  await play.click();
  await expect(slider).toHaveValue(max);
  await expect(play).toBeDisabled();
  await expect(slider).toHaveAttribute('min', min);
  await expect(slider).toHaveAttribute('max', max);
});

test('changes playback speed while preserving the scene clock', async ({ page }) => {
  await page.clock.install({ time: new Date('2025-10-09T16:00:00Z') });
  await page.goto('/#spacial');
  const speed = page.getByLabel('Playback speed');
  const slider = page.getByRole('slider', { name: 'Scene time' });
  await expect(slider).toBeVisible();
  await page.clock.pauseAt(new Date('2025-10-09T16:01:00Z'));
  await slider.press('Home');
  const start = Number(await slider.inputValue());
  await speed.selectOption('900');
  await page.getByRole('button', { name: 'Time lapse' }).click();
  await page.clock.fastForward(2000);
  await expect(slider).toHaveValue(String(start + 30 * 60_000));
  await speed.selectOption('21600');
  await expect(slider).toHaveValue(String(start + 30 * 60_000));
  await page.clock.fastForward(1000);
  await expect(slider).toHaveValue(String(start + 6.5 * 3_600_000));
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await speed.selectOption('1');
  await page.clock.fastForward(60000);
  await expect(slider).toHaveValue(String(start + 6.5 * 3_600_000));
  await page.getByRole('button', { name: 'Time lapse' }).click();
  await page.clock.fastForward(60000);
  await expect(slider).toHaveValue(String(start + 6.5 * 3_600_000 + 60_000));
});

test('station card overlays the globe and two shallow tidal lobes rise above its silhouette', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      image: CanvasImageSource,
      ...coords: number[]
    ) {
      const [x, y, w, h] = coords;
      if (
        this.canvas.matches('.orbital-stage canvas') &&
        image instanceof HTMLCanvasElement &&
        coords.length === 4
      ) {
        const transform = this.getTransform();
        const last = JSON.parse(this.canvas.dataset.disks ?? '[]').slice(-1);
        this.canvas.dataset.disks = JSON.stringify([
          ...last,
          [
            (x + w / 2) * transform.a + transform.e,
            (y + h / 2) * transform.d + transform.f,
            (w * transform.a) / 2,
          ],
        ]);
      }
      Reflect.apply(draw, this, [image, ...coords]);
    };
  });
  await page.goto('/#spacial');
  await page.getByRole('button', { name: 'Choose time' }).click();
  await page.getByLabel(/Date and time/).fill('2025-10-09T14:51');
  await page.getByRole('button', { name: 'Show this time' }).click();
  await page.getByRole('button', { name: 'Face station' }).click();
  await page.getByRole('button', { name: 'Moon only' }).click();
  const lag = page.getByLabel('Ocean response lag');
  await expect(lag).toHaveValue('2');
  await lag.selectOption('0');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const card = page.locator('.station-callout');
  await expect(card).toHaveCSS('background-color', 'rgba(10, 27, 40, 0.8)');
  await card.scrollIntoViewIfNeeded();
  expect(
    await card.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return document
        .elementFromPoint(rect.left + 10, rect.top + 10)
        ?.matches('.orbital-stage canvas');
    }),
  ).toBe(true);
  const sampleLimb = (ratio: number) =>
    page.locator('.orbital-stage canvas').evaluate((el: HTMLCanvasElement, ratio) => {
      const [x, y, r] = (JSON.parse(el.dataset.disks!) as number[][]).sort(
        (a, b) => b[2] - a[2],
      )[0];
      const pixels = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
      const samples: number[][] = [];
      for (let i = 0; i < 360; i++) {
        const theta = (i * Math.PI) / 180;
        const px = Math.floor(x + ratio * r * Math.cos(theta)),
          py = Math.floor(y + ratio * r * Math.sin(theta));
        const offset = 4 * (py * el.width + px);
        const alpha = pixels[offset + 3];
        samples.push([
          (pixels[offset] * alpha) / 255,
          (pixels[offset + 1] * alpha) / 255,
          (pixels[offset + 2] * alpha) / 255,
          alpha,
        ]);
      }
      return samples;
    }, ratio);
  const raised = await sampleLimb(1.035);
  const gravityCurve = await page.locator('.latitude-profile polyline').getAttribute('points');
  await lag.selectOption('3');
  await expect(page.locator('.latitude-profile polyline')).toHaveAttribute('points', gravityCurve!);
  const delayed = await sampleLimb(1.035);
  const changed = (a: number[], b: number[]) => a.some((value, i) => Math.abs(value - b[i]) > 18);
  expect(delayed.filter((sample, i) => changed(sample, raised[i])).length).toBeGreaterThan(15);
  // Stars, leader and orbital paths can cross individual samples around Earth's edge.
  expect((await sampleLimb(1.16)).filter(s => s[3] === 0).length / 360).toBeGreaterThan(0.7);
  await page.getByRole('checkbox', { name: 'Show tidal bulges' }).uncheck();
  const bare = await sampleLimb(1.035);
  const relief = raised.map((sample, i) => changed(sample, bare[i]));
  const onClearSky = raised.filter(
    ([red, green, blue, alpha], i) =>
      relief[i] &&
      bare[i][3] === 0 &&
      blue > green &&
      green > red &&
      Math.abs((255 * red) / alpha - 183) < 8,
  );
  expect(onClearSky.length).toBeGreaterThan(15);
  expect(Math.abs(Math.max(...onClearSky.map(sample => sample[3])) - 255 * 0.25)).toBeLessThan(2);
  const antipodal = relief.filter((present, i) => present && relief[(i + 180) % 360]).length;
  expect(antipodal).toBeGreaterThan(35);
  expect(relief.filter(Boolean).length).toBeLessThan(290);
});

test('higher tides raise the station waterline while its marker stays on the globe', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const arc = CanvasRenderingContext2D.prototype.arc;
    CanvasRenderingContext2D.prototype.arc = function (...args) {
      if (this.canvas.matches('.orbital-stage canvas') && args[2] === 7)
        this.canvas.dataset.stationPin = JSON.stringify(args.slice(0, 2));
      arc.apply(this, args);
    };
  });
  await page.route('**/api/scene-day?**', async route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const day = Date.parse(date + 'T00:00Z'),
      high = date === '2025-10-09' ? 1.27 : 0.98;
    const tides = Array.from({ length: 13 }, (_, i) => ({
      t: day + (i - 4) * 6 * 3600000,
      type: i % 2 ? 'H' : 'L',
      v: i % 2 ? high : -0.12,
    }));
    await route.fulfill({
      json: {
        site: 'local-TST01',
        day,
        tides,
        astronomical: [],
        observed: [{ t: day + 18 * 3600000, v: 2.11 }],
      },
    });
  });
  await page.goto('/#spacial');
  const diagram = page.locator('.station-level-gauge');
  const inspect = async (date: string, high: string) => {
    await page.getByRole('button', { name: 'Choose time' }).click();
    await page.getByLabel(/Date and time/).fill(date + 'T14:00');
    await page.getByRole('button', { name: 'Show this time' }).click();
    await expect(diagram).toContainText('Day’s predicted high ' + high);
    await expect(diagram).toContainText(high + ' ft MLLW');
    return Number(await diagram.locator('.station-waterline').getAttribute('y1'));
  };
  const smaller = await inspect('2025-10-29', '0.98');
  const larger = await inspect('2025-10-09', '1.27');
  expect(larger).toBeLessThan(smaller - 3);
  const globe = page.locator('.orbital-stage canvas');
  const pin = await globe.getAttribute('data-station-pin');
  expect(pin).toBeTruthy();
  const overlay = page.getByRole('checkbox', { name: 'Show tidal bulges' });
  await overlay.uncheck();
  await expect(globe).toHaveAttribute('data-station-pin', pin!);
  await overlay.check();
  await page.getByRole('button', { name: 'Moon + Sun' }).click();
  await expect(globe).toHaveAttribute('data-station-pin', pin!);
  await page.getByRole('button', { name: 'Gauge level', exact: true }).click();
  await expect(diagram).toContainText('Historical observation');
  await expect(diagram).toContainText('2.11 ft MHHW');
  await expect(diagram.locator('.day-high-line')).toHaveCount(0);
  await expect(globe).toHaveAttribute('data-station-pin', pin!);
});

test('redraws the paused scene when its station card or canvas resizes', async ({ page }) => {
  await page.addInitScript(() => {
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (args[0] === 'Earth') {
        const card = this.canvas.parentElement!.querySelector('.station-callout')!;
        this.canvas.dataset.drawnCardWidth = String(card.getBoundingClientRect().width);
      }
      fillText.apply(this, args);
    };
  });
  await page.goto('/#spacial');
  await page.getByRole('button', { name: 'Back one hour' }).click();
  await expect(page.locator('.station-callout')).toContainText('Historical observation');
  await page.evaluate(() => document.fonts.ready);
  const canvas = page.locator('.orbital-stage canvas');
  await expect(canvas).not.toHaveAttribute('data-drawn-card-width', '170');
  await page.locator('.station-callout').evaluate(card => {
    card.style.width = '170px';
  });
  await expect(canvas).toHaveAttribute('data-drawn-card-width', '170');
  const width = await canvas.getAttribute('width');
  await page.locator('.orbital-stage').evaluate(stage => {
    stage.style.width = '80%';
  });
  await expect(canvas).not.toHaveAttribute('width', width!);
});

test('Sun stays anchored and Earth moves to the opposite side over half a year', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      if (text === 'Earth' || text === 'Sun')
        this.canvas.dataset[text.toLowerCase()] = JSON.stringify([x, y]);
      fill.call(this, text, x, y, maxWidth);
    };
  });
  await page.goto('/#spacial');
  const frame = async (date: string) => {
    await page.getByRole('button', { name: 'Choose time' }).click();
    await page.getByLabel(/Date and time/).fill(date);
    await page.getByRole('button', { name: 'Show this time' }).click();
    return page.locator('.orbital-stage canvas').evaluate((el: HTMLCanvasElement) => ({
      sun: JSON.parse(el.dataset.sun!) as number[],
      earth: JSON.parse(el.dataset.earth!) as number[],
    }));
  };
  const winter = await frame('2025-01-01T12:00'),
    summer = await frame('2025-07-01T12:00');
  expect(Math.hypot(winter.sun[0] - summer.sun[0], winter.sun[1] - summer.sun[1])).toBeLessThan(1);
  const a = winter.earth.map((v, i) => v - winter.sun[i]),
    b = summer.earth.map((v, i) => v - summer.sun[i]);
  expect(a[0] * b[0] + a[1] * b[1]).toBeLessThan(0);
});
