// A picture's pixels with their colours as stored, whatever their alpha (null where WebGL is missing: then a 2D
// canvas). A 2D canvas keeps colours premultiplied, so where the alpha is small they come back rounded to a few steps
// and tinted (2026-11-17 09:49, the loading screen: "weird reddish artifact on lightened rock top left of the
// logo"). WebGL uploads them untouched. Every read of a picture's pixels goes through here: the loading screen's
// order of appearance, the cut-out textures' edge bleed, the HUD symbols made denser.
export function pixelsOf(bmp: TexImageSource & { width: number; height: number }): ImageData | null {
  const c = document.createElement("canvas");
  Object.assign(c, { width: bmp.width, height: bmp.height });
  const gl = c.getContext("webgl", { premultipliedAlpha: false });
  if (!gl) return null;
  try {
    const fb = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
    const px = new Uint8ClampedArray(bmp.width * bmp.height * 4);
    gl.readPixels(0, 0, bmp.width, bmp.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return new ImageData(px, bmp.width, bmp.height);
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
