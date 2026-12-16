// src/components/molstar/rendering/postprocessing-config.ts
import { Color } from 'molstar/lib/mol-util/color';

export const STYLIZED_POSTPROCESSING = {
    outline: {
        name: 'on' as const,
        params: {
            scale: 0.5,
            color: Color(0x000000),
            threshold: 0.33,
            includeTransparent: true
        }
    },
    occlusion: {
        name: 'on' as const,
        params: {
            multiScale: { name: 'off' as const, params: {} },
            radius: 5,
            bias: 0.8,
            blurKernelSize: 15,
            blurDepthBias: 0.5,
            samples: 32,
            resolutionScale: 1,
            color: Color(0x000000)
        }
    },
    shadow: {
        name: 'off' as const,
        params: {}
    }
};

/**
 * A tile of the tiled 3D view: the same outline, so a ghosted chain there reads like the
 * reference chain in the main viewer, and no ambient occlusion. Occlusion is the costly pass,
 * it is paid once per tile on every frame of a shared camera move, and it adds next to nothing
 * to a flat, mostly transparent cartoon. To give tiles the full look, use STYLIZED_POSTPROCESSING.
 */
export const TILE_POSTPROCESSING = {
    outline: STYLIZED_POSTPROCESSING.outline,
    occlusion: { name: 'off' as const, params: {} },
    shadow: { name: 'off' as const, params: {} },
};

/**
 * typeParams for ball-and-stick representations of ligands / pocket / interface
 * residues. Passing `ignoreLight: true` makes them render with the same flat,
 * unlit material as the protein cartoon (which also sets ignoreLight). Without
 * it, Molstar's default lit material gives ligands a shiny/metallic ("irony")
 * look that clashes with the illustrative outline + AO style.
 *
 * Use this anywhere a ball-and-stick rep is added so the flat look can't regress.
 */
export function flatBallAndStickParams(sizeFactor: number) {
    return { sizeFactor, ignoreLight: true };
}