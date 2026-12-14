import assert from 'node:assert/strict';
import test from 'node:test';
import { artworkStyle, measureCrop, panCrop } from '../src/lib/backgroundCrop';

test('a cover crop only pans along the overflowing axis and clamps to both edges', () => {
  const wide = measureCrop('champion', undefined, 200, 200, 2);
  assert.deepEqual(panCrop(wide, 20, -50), { x: 40, y: 37, zoom: 100 });
  assert.deepEqual(panCrop(wide, -400, 0), { x: 100, y: 37, zoom: 100 });

  const row = measureCrop('standings', undefined, 400, 25, 1);
  assert.deepEqual(panCrop(row, 30, 200), { x: 50, y: 0, zoom: 100 });
  assert.deepEqual(panCrop(row, 0, -300), { x: 50, y: 100, zoom: 100 });
});

test('starting a drag respects automatic focus, including edge clamping', () => {
  const focus = { x: 35, y: 40 };
  assert.deepEqual(measureCrop('detail', focus, 400, 200, 1).crop, { x: 35, y: 52, zoom: 100 });
  assert.deepEqual(measureCrop('contender', focus, 200, 200, 1.2).crop, { x: 0, y: 40, zoom: 100 });
  assert.deepEqual(measureCrop('standings', focus, 400, 200, 1).crop, { x: 35, y: 30, zoom: 100 });
});

test('zoomed panning uses the full scaled image and keeps the same anchor across views', () => {
  const start = measureCrop('detail', { x: 50, y: 50, zoom: 200 }, 300, 100, 2);
  const crop = panCrop(start, -90, 60);
  assert.deepEqual(crop, { x: 80, y: 20, zoom: 200 });
  assert.deepEqual(artworkStyle('detail', crop), {
    objectPosition: '80% 20%', transformOrigin: '80% 20%', transform: 'scale(2)',
  });
  assert.deepEqual(measureCrop('detail', crop, 250, 250, 2).crop, crop);
  assert.deepEqual(artworkStyle('standings', crop), artworkStyle('detail', crop));
});
