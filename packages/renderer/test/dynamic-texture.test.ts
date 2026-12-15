import { createSignal, flush as flushSolid } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import { createDynamicTexture, type DynamicTextureSource } from "@tv-stack/renderer";
import { createElement, effect, render, setProp } from "@tv-stack/renderer/solid";
import { fakeImages, fakeRenderer } from "./fake-gl";

const globals = ["XMLHttpRequest", "createImageBitmap", "self"];
afterEach(() => {
  for (const g of globals) delete (globalThis as Record<string, unknown>)[g];
});

function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  return { width, height } as unknown as HTMLCanvasElement;
}

function fakeBitmap(width: number, height: number): ImageBitmap {
  return { width, height, close() {} } as unknown as ImageBitmap;
}

function fakeVideo(videoWidth: number, videoHeight: number, readyState: number): HTMLVideoElement {
  return { videoWidth, videoHeight, readyState, width: 0, height: 0 } as unknown as HTMLVideoElement;
}

describe("DynamicTexture", () => {
  test("creates a WebGL1 NPOT-safe texture and uploads on first frame without URL probing", () => {
    const { renderer, drawn, gl } = fakeRenderer();
    const src = fakeCanvas(854, 480); // NPOT 480p
    const tex = createDynamicTexture(src);
    const node = renderer.createNode({ x: 10, y: 20, w: 427, h: 240, texture: tex });
    renderer.root.insert(node);
    renderer.flush();

    expect(tex.width).toBe(854);
    expect(tex.height).toBe(480);
    expect(gl.createdTextures).toHaveLength(1);
    expect(gl.liveTextures.size).toBe(1);
    expect(gl.texParams.get(gl.createdTextures[0]!)).toEqual({
      TEXTURE_MIN_FILTER: "LINEAR",
      TEXTURE_MAG_FILTER: "LINEAR",
      TEXTURE_WRAP_S: "CLAMP_TO_EDGE",
      TEXTURE_WRAP_T: "CLAMP_TO_EDGE",
    });
    // Initial upload uses 6-arg texImage2D directly with the source (no dummy null allocation).
    expect(gl.texImage2D).toHaveLength(1);
    expect(gl.texImage2D[0]!.args).toHaveLength(6);
    expect(gl.texImage2D[0]!.args[5]).toBe(src);
    expect(gl.texSubImage2D).toHaveLength(0);
    expect(renderer.stats.imageBytes).toBe(854 * 480 * 4);
    expect(renderer.stats.textureBytes).toBe(854 * 480 * 4);
    expect(drawn()).toHaveLength(1);
    expect([drawn()[0]!.x0, drawn()[0]!.y0, drawn()[0]!.x1, drawn()[0]!.y1]).toEqual([10, 20, 437, 260]);
  });

  test("same-size 60 fps updates upload in place with texSubImage2D and zero draw-order rebuilds", () => {
    const { renderer, gl } = fakeRenderer();
    const canvas = fakeCanvas(1280, 720);
    const tex = createDynamicTexture(canvas);
    const node = renderer.createNode({ w: 960, h: 540, texture: tex, radius: 8 });
    renderer.root.insert(node);
    renderer.flush();

    expect(gl.texImage2D).toHaveLength(1);
    const vUploadsAfterInit = gl.vertexUploads;
    const iUploadsAfterInit = gl.indexUploads;

    // Simulate 10 consecutive frames via update() and invalidate().
    for (let i = 0; i < 10; i++) {
      if (i % 2 === 0) tex.update();
      else tex.invalidate();
      renderer.flush();
      expect(renderer.stats.rebuilt).toBe(false);
      expect(renderer.stats.written).toBe(0);
      expect(renderer.stats.drawCalls).toBe(1);
      expect(renderer.stats.uploadBytes).toBe(1280 * 720 * 4);
    }

    expect(gl.createdTextures).toHaveLength(1);
    expect(gl.texImage2D).toHaveLength(1);
    expect(gl.texSubImage2D).toHaveLength(10);
    expect(gl.vertexUploads).toBe(vUploadsAfterInit);
    expect(gl.indexUploads).toBe(iUploadsAfterInit);

    // An idle flush with no tex.update() does no work and no GL upload.
    const framesBefore = renderer.stats.frames;
    renderer.flush();
    expect(renderer.stats.frames).toBe(framesBefore);
    expect(gl.texSubImage2D).toHaveLength(10);
  });

  test("updating inside addTicker uploads and draws in the same frame", () => {
    const { renderer, gl } = fakeRenderer();
    const canvas = fakeCanvas(640, 360);
    const tex = createDynamicTexture(canvas);
    renderer.root.insert(renderer.createNode({ w: 640, h: 360, texture: tex }));
    renderer.flush();

    let ticks = 0;
    renderer.addTicker(() => {
      tex.update();
      return ++ticks < 3;
    });
    renderer.flush();
    expect(gl.texSubImage2D).toHaveLength(1);
    expect(renderer.stats.rebuilt).toBe(false);
    expect(renderer.stats.drawCalls).toBe(1);
  });

  test("swapping ImageBitmap frames of the same size uploads in place without reallocation", () => {
    const { renderer, gl } = fakeRenderer();
    const bmp1 = fakeBitmap(500, 300);
    const bmp2 = fakeBitmap(500, 300);
    const tex = createDynamicTexture(bmp1);
    renderer.root.insert(renderer.createNode({ w: 500, h: 300, texture: tex }));
    renderer.flush();

    tex.update(bmp2);
    renderer.flush();

    expect(gl.texImage2D).toHaveLength(1);
    expect(gl.texSubImage2D).toHaveLength(1);
    expect(gl.texSubImage2D[0]!.args[6]).toBe(bmp2);
    expect(renderer.stats.rebuilt).toBe(false);
  });

  test("handles source dimension changes with texImage2D and updates fit geometry and byte stats", () => {
    const { renderer, drawn, gl } = fakeRenderer();
    const canvas = fakeCanvas(800, 400); // 2:1
    const tex = createDynamicTexture(canvas);
    const node = renderer.createNode({ x: 0, y: 0, w: 400, h: 400, texture: tex, fit: "contain" });
    renderer.root.insert(node);
    renderer.flush();

    expect(tex.width).toBe(800);
    expect(tex.height).toBe(400);
    expect(renderer.stats.imageBytes).toBe(800 * 400 * 4);
    expect([drawn()[0]!.x0, drawn()[0]!.y0, drawn()[0]!.x1, drawn()[0]!.y1]).toEqual([0, 100, 400, 300]);

    // Resize the canvas to 1:2 portrait (300x600).
    (canvas as { width: number; height: number }).width = 300;
    (canvas as { width: number; height: number }).height = 600;
    tex.update();
    renderer.flush();

    expect(gl.createdTextures).toHaveLength(1); // Reuses the same WebGLTexture handle!
    expect(gl.texImage2D).toHaveLength(2);
    expect(tex.width).toBe(300);
    expect(tex.height).toBe(600);
    expect(renderer.stats.imageBytes).toBe(300 * 600 * 4);
    // Contain now centers a 200x400 portrait box inside 400x400.
    expect([drawn()[0]!.x0, drawn()[0]!.y0, drawn()[0]!.x1, drawn()[0]!.y1]).toEqual([100, 0, 300, 400]);

    // Cover fills the full 400x400 box while cropping UVs vertically.
    node.fit = "cover";
    renderer.flush();
    expect([drawn()[0]!.x0, drawn()[0]!.y0, drawn()[0]!.x1, drawn()[0]!.y1]).toEqual([0, 0, 400, 400]);
  });

  test("handles null and unready video/canvas sources safely", () => {
    const { renderer, drawn, gl } = fakeRenderer();
    const video = fakeVideo(0, 0, 0);
    const tex = createDynamicTexture(null);
    const node = renderer.createNode({ w: 640, h: 360, texture: tex });
    renderer.root.insert(node);
    renderer.flush();

    expect(gl.createdTextures).toHaveLength(0);
    expect(gl.texImage2D).toHaveLength(0);
    expect(drawn()).toHaveLength(0);

    // Bind unready video (readyState 0, 0x0): no GL texture created, no upload error.
    tex.source = video;
    renderer.flush();
    expect(gl.createdTextures).toHaveLength(0);
    expect(gl.texImage2D).toHaveLength(0);
    expect(drawn()).toHaveLength(0);

    // Video loads metadata but readyState is still 1 (< HAVE_CURRENT_DATA): still waits safely.
    Object.assign(video, { videoWidth: 1280, videoHeight: 720, readyState: 1 });
    tex.update();
    renderer.flush();
    expect(gl.createdTextures).toHaveLength(0);
    expect(drawn()).toHaveLength(0);

    // Video reaches HAVE_CURRENT_DATA (2): uploads and draws immediately!
    Object.assign(video, { readyState: 2 });
    tex.update();
    renderer.flush();
    expect(gl.createdTextures).toHaveLength(1);
    expect(gl.texImage2D).toHaveLength(1);
    expect(tex.width).toBe(1280);
    expect(tex.height).toBe(720);
    expect(drawn()).toHaveLength(1);

    // Same video temporarily drops readyState during a seek: keeps last frame safely without GL call.
    Object.assign(video, { readyState: 1 });
    tex.update();
    renderer.flush();
    expect(gl.texImage2D).toHaveLength(1);
    expect(gl.texSubImage2D).toHaveLength(0);
    expect(gl.liveTextures.size).toBe(1);

    // Switching to a different unready source clears the previous texture so stale pixels are not shown.
    tex.update(fakeCanvas(0, 0));
    renderer.flush();
    expect(gl.liveTextures.size).toBe(0);
    expect(tex.width).toBe(0);
    expect(drawn()).toHaveLength(0);

    // Providing a ready source draws again; setting null frees GPU texture immediately.
    tex.update(fakeCanvas(320, 180));
    renderer.flush();
    expect(gl.liveTextures.size).toBe(1);
    expect(drawn()).toHaveLength(1);

    tex.update(null);
    renderer.flush();
    expect(gl.liveTextures.size).toBe(0);
    expect(renderer.stats.imageBytes).toBe(0);
    expect(drawn()).toHaveLength(0);
  });

  test("shares one WebGLTexture across multiple nodes and deletes only when last user detaches", () => {
    const { renderer, drawn, gl } = fakeRenderer();
    const canvas = fakeCanvas(640, 360);
    const tex = createDynamicTexture(canvas);
    const a = renderer.createNode({ x: 0, y: 0, w: 320, h: 180, texture: tex });
    const b = renderer.createNode({ x: 400, y: 0, w: 320, h: 180, texture: tex });
    renderer.root.insert(a);
    renderer.root.insert(b);
    renderer.flush();

    expect(gl.createdTextures).toHaveLength(1);
    expect(gl.texImage2D).toHaveLength(1);
    expect(drawn()).toHaveLength(2);
    // Both non-overlapping quads use the same texture and batch into 1 draw call.
    expect(renderer.stats.drawCalls).toBe(1);

    tex.update();
    renderer.flush();
    expect(gl.texSubImage2D).toHaveLength(1);
    expect(renderer.stats.drawCalls).toBe(1);

    // Removing first node keeps texture alive for second node.
    renderer.root.remove(a);
    renderer.flush();
    expect(gl.liveTextures.size).toBe(1);
    expect(gl.deletedTextures).toHaveLength(0);
    expect(drawn()).toHaveLength(1);

    // Removing last node deletes the WebGL texture when the frame detaches it.
    renderer.root.remove(b);
    renderer.flush();
    expect(gl.liveTextures.size).toBe(0);
    expect(gl.deletedTextures).toHaveLength(1);
    expect(renderer.stats.imageBytes).toBe(0);
    expect(drawn()).toHaveLength(0);

    // Re-inserting recreates and re-uploads from the retained CPU source.
    renderer.root.insert(a);
    renderer.flush();
    expect(gl.liveTextures.size).toBe(1);
    expect(gl.texImage2D).toHaveLength(2);
    expect(drawn()).toHaveLength(1);
  });

  test("deletes WebGL textures cleanly on node.texture swap, tex.destroy, and renderer.destroy", () => {
    const { renderer, drawn, gl } = fakeRenderer();
    const tex1 = createDynamicTexture(fakeCanvas(200, 100));
    const tex2 = createDynamicTexture(fakeCanvas(300, 150));
    const node = renderer.createNode({ w: 200, h: 100, texture: tex1 });
    renderer.root.insert(node);
    renderer.flush();
    expect(gl.liveTextures.size).toBe(1);

    // Swapping to tex2 deletes tex1's GL texture and uploads tex2.
    node.texture = tex2;
    renderer.flush();
    expect(gl.deletedTextures).toHaveLength(1);
    expect(gl.liveTextures.size).toBe(1);
    expect(renderer.stats.imageBytes).toBe(300 * 150 * 4);

    // Destroying tex2 deletes its GL texture and removes the quad.
    tex2.destroy();
    expect(tex2.destroyed).toBe(true);
    expect(gl.liveTextures.size).toBe(0);
    renderer.flush();
    expect(drawn()).toHaveLength(0);
    expect(renderer.stats.imageBytes).toBe(0);

    // Calling update() on a destroyed texture is a safe no-op.
    tex2.update(fakeCanvas(100, 100));
    renderer.flush();
    expect(gl.liveTextures.size).toBe(0);

    // renderer.destroy() deletes every active dynamic texture.
    const tex3 = createDynamicTexture(fakeCanvas(128, 128));
    node.texture = tex3;
    renderer.flush();
    expect(gl.liveTextures.size).toBe(1);
    renderer.destroy();
    expect(gl.liveTextures.size).toBe(0);
  });

  test("recovers dynamic textures cleanly after WebGL context loss and restore", () => {
    const { renderer, drawn, gl } = fakeRenderer();
    const canvas = fakeCanvas(640, 360);
    const tex = createDynamicTexture(canvas);
    renderer.root.insert(renderer.createNode({ w: 640, h: 360, texture: tex }));
    renderer.flush();

    const firstHandle = gl.createdTextures[0]!;
    expect(gl.texImage2D).toHaveLength(1);

    gl.loseContext();
    // Updates during context loss do not make GL calls.
    tex.update();
    renderer.flush();
    expect(gl.texSubImage2D).toHaveLength(0);

    gl.restoreContext();
    renderer.flush();

    expect(renderer.stats.contextLosses).toBe(1);
    expect(gl.createdTextures).toHaveLength(2);
    expect(gl.createdTextures[1]).not.toBe(firstHandle);
    expect(gl.texImage2D).toHaveLength(2);
    expect(gl.drawTextures).toContain(gl.createdTextures[1]);
    expect(drawn()).toHaveLength(1);
  });

  test("texture takes precedence over src and falling back to src works when texture is cleared", async () => {
    fakeImages({ "a.png": [400, 200] });
    const { renderer, drawn, gl, settle } = fakeRenderer();
    const dyn = createDynamicTexture(fakeCanvas(640, 360));
    const node = renderer.createNode({ w: 400, h: 200, src: "a.png", texture: dyn });
    renderer.root.insert(node);
    await settle();

    // Only the dynamic texture is created; URL image is not loaded while texture is bound.
    expect(gl.createdTextures).toHaveLength(1);
    expect(gl.liveTextures.size).toBe(1);
    expect(drawn()).toHaveLength(1);

    // Clearing node.texture deletes the dynamic GL texture and falls back to src.
    node.texture = null;
    await settle();
    expect(gl.deletedTextures).toHaveLength(1);
    expect(gl.liveTextures.size).toBe(1); // the atlas page for a.png
    expect(drawn()).toHaveLength(1);
  });

  test("works through @tv-stack/renderer/solid binding and cleans up on unmount", () => {
    const { renderer, drawn, gl } = fakeRenderer();
    const [tex, setTex] = createSignal<ReturnType<typeof createDynamicTexture> | null>(
      createDynamicTexture(fakeCanvas(400, 225)),
    );
    const dispose = render(() => {
      const el = createElement("view");
      setProp(el, "w", 400);
      setProp(el, "h", 225);
      effect(
        () => tex(),
        (t) => {
          setProp(el, "texture", t);
        },
      );
      return el;
    }, renderer);
    flushSolid();
    renderer.flush();

    expect(gl.liveTextures.size).toBe(1);
    expect(drawn()).toHaveLength(1);

    const next = createDynamicTexture(fakeCanvas(800, 450));
    setTex(next);
    flushSolid();
    renderer.flush();
    expect(gl.deletedTextures).toHaveLength(1);
    expect(gl.liveTextures.size).toBe(1);
    expect(next.width).toBe(800);

    dispose();
    renderer.flush();
    expect(gl.liveTextures.size).toBe(0);
  });
});

describe("renderer.resize", () => {
  test("updates viewport, canvas backing store, root bounds, layout, and preserves GL textures", async () => {
    fakeImages({ "a.png": [400, 200] });
    const { renderer, drawn, gl, settle } = fakeRenderer({ width: 1280, height: 720, ratio: 1 });
    renderer.root.layout = "row";
    const left = renderer.createNode({ w: 200, h: 100, src: "a.png" });
    const dyn = createDynamicTexture(fakeCanvas(640, 360));
    const layouts: unknown[] = [];
    const main = renderer.createNode({
      grow: 1,
      h: 400,
      texture: dyn,
      onLayout: (_n, l) => layouts.push(l),
    });
    renderer.root.insert(left);
    renderer.root.insert(main);
    await settle();

    expect(renderer.width).toBe(1280);
    expect(renderer.height).toBe(720);
    expect(renderer.ratio).toBe(1);
    expect(renderer.canvas.width).toBe(1280);
    expect(renderer.canvas.height).toBe(720);
    expect(gl.viewport).toEqual([0, 0, 1280, 720]);
    expect(gl.resolution).toEqual([1280, 720]);
    expect(layouts).toEqual([{ x: 200, y: 0, w: 1080, h: 400 }]);
    const liveBefore = gl.liveTextures.size;
    expect(liveBefore).toBe(2); // 1 atlas page + 1 dynamic texture

    // Resize stage to 1600x900 (same ratio): preserves all existing GL textures!
    renderer.resize(1600, 900);
    renderer.flush();

    expect(renderer.width).toBe(1600);
    expect(renderer.height).toBe(900);
    expect(renderer.ratio).toBe(1);
    expect(renderer.root.w).toBe(1600);
    expect(renderer.root.h).toBe(900);
    expect(renderer.canvas.width).toBe(1600);
    expect(renderer.canvas.height).toBe(900);
    expect(gl.viewport).toEqual([0, 0, 1600, 900]);
    expect(gl.resolution).toEqual([1600, 900]);
    expect(gl.deletedTextures).toHaveLength(0);
    expect(gl.liveTextures.size).toBe(liveBefore);
    expect(layouts.at(-1)).toEqual({ x: 200, y: 0, w: 1400, h: 400 });
    expect(drawn()).toHaveLength(2);
  });

  test("updating ratio (DPR) scales backing store, quads, and layer offsets without spurious onLayout", () => {
    const { renderer, drawn, offsets, gl } = fakeRenderer({ width: 1000, height: 600, ratio: 1 });
    const layouts: unknown[] = [];
    const layer = renderer.createNode({ x: 50, y: 40, w: 400, h: 200, layer: true });
    const box = renderer.createNode({
      x: 10,
      y: 20,
      w: 100,
      h: 50,
      color: 0xff0000ff,
      onLayout: (_n, l) => layouts.push(l),
    });
    layer.insert(box);
    renderer.root.insert(layer);
    renderer.flush();

    expect(layouts).toHaveLength(1);
    expect([drawn()[0]!.x0, drawn()[0]!.y0, drawn()[0]!.x1, drawn()[0]!.y1]).toEqual([10, 20, 110, 70]);
    expect(offsets().slice(0, 2)).toEqual([50, 40]);

    // Switch DPR from 1 to 2 at the same stage size.
    renderer.resize(1000, 600, 2);
    renderer.flush();

    expect(renderer.width).toBe(1000);
    expect(renderer.height).toBe(600);
    expect(renderer.ratio).toBe(2);
    expect(renderer.canvas.width).toBe(2000);
    expect(renderer.canvas.height).toBe(1200);
    expect(gl.viewport).toEqual([0, 0, 2000, 1200]);
    expect(gl.resolution).toEqual([2000, 1200]);
    expect([drawn()[0]!.x0, drawn()[0]!.y0, drawn()[0]!.x1, drawn()[0]!.y1]).toEqual([20, 40, 220, 140]);
    expect(offsets().slice(0, 2)).toEqual([100, 80]);
    // Stage box of `box` did not change, so onLayout was not called again.
    expect(layouts).toHaveLength(1);
  });

  test("reveals off-screen nodes when viewport grows and culls nodes when viewport shrinks", () => {
    const { renderer, drawn } = fakeRenderer({ width: 800, height: 600 });
    const near = renderer.createNode({ x: 10, y: 10, w: 100, h: 100, color: 0xff0000ff });
    const far = renderer.createNode({ x: 1000, y: 10, w: 100, h: 100, color: 0x00ff00ff });
    renderer.root.insert(near);
    renderer.root.insert(far);
    renderer.flush();

    expect(drawn()).toHaveLength(1);

    renderer.resize(1400, 600);
    renderer.flush();
    expect(drawn()).toHaveLength(2);

    renderer.resize(800, 600);
    renderer.flush();
    expect(drawn()).toHaveLength(1);
  });

  test("resize with identical dimensions is a no-op and resize after destroy is ignored", () => {
    const { renderer } = fakeRenderer({ width: 1280, height: 720, ratio: 1 });
    renderer.root.insert(renderer.createNode({ w: 100, h: 100, color: 0xffffffff }));
    renderer.flush();

    const framesBefore = renderer.stats.frames;
    renderer.resize(1280, 720);
    renderer.resize(1280, 720, 1);
    renderer.flush();
    expect(renderer.stats.frames).toBe(framesBefore);

    renderer.destroy();
    renderer.resize(800, 600, 2);
    expect(renderer.width).toBe(1280);
    expect(renderer.height).toBe(720);
    expect(renderer.ratio).toBe(1);
  });

  test("accepts OffscreenCanvas-shaped sources", () => {
    const { renderer, drawn, gl } = fakeRenderer();
    const offscreen = { width: 320, height: 240 } as unknown as DynamicTextureSource;
    const tex = createDynamicTexture(offscreen);
    renderer.root.insert(renderer.createNode({ w: 320, h: 240, texture: tex }));
    renderer.flush();

    expect(tex.width).toBe(320);
    expect(tex.height).toBe(240);
    expect(gl.texImage2D).toHaveLength(1);
    expect(drawn()).toHaveLength(1);
  });

  test("resize during context loss applies the new dimensions when context restores", () => {
    const { renderer, gl } = fakeRenderer({ width: 1280, height: 720, ratio: 1 });
    renderer.root.insert(renderer.createNode({ w: 200, h: 100, color: 0xffffffff }));
    renderer.flush();

    gl.loseContext();
    renderer.resize(1920, 1080, 1.5);
    expect(renderer.width).toBe(1920);
    expect(renderer.height).toBe(1080);
    expect(renderer.ratio).toBe(1.5);
    expect(renderer.canvas.width).toBe(2880);
    expect(renderer.canvas.height).toBe(1620);

    gl.restoreContext();
    renderer.flush();
    expect(gl.viewport).toEqual([0, 0, 2880, 1620]);
    expect(gl.resolution).toEqual([2880, 1620]);
  });
});
