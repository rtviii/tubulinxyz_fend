import React, { forwardRef } from 'react';
import { DefaultPluginUISpec, PluginUISpec } from "molstar/lib/mol-plugin-ui/spec";
import { PluginConfig } from 'molstar/lib/mol-plugin/config';
import { PluginBehaviors } from 'molstar/lib/mol-plugin/behavior';
import { DefaultPluginSpec, PluginSpec } from "molstar/lib/mol-plugin/spec";
import { StateTransforms } from "molstar/lib/mol-plugin-state/transforms";
import { StateActions } from 'molstar/lib/mol-plugin-state/actions';

import './mstar.css';
import "molstar/lib/mol-plugin-ui/skin/light.scss";

export const ribxzSpec: PluginUISpec = {
  ...DefaultPluginUISpec(),
  behaviors: [
    PluginSpec.Behavior(PluginBehaviors.Representation.HighlightLoci, { mark: true }),
    PluginSpec.Behavior(PluginBehaviors.Representation.DefaultLociLabelProvider),
    // PluginSpec.Behavior(PluginBehaviors.Camera.FocusLoci),
    // PluginSpec.Behavior(PluginBehaviors.Representation.FocusLoci),
    PluginSpec.Behavior(PluginBehaviors.Representation.SelectLoci),
    PluginSpec.Behavior(PluginBehaviors.CustomProps.StructureInfo),
    PluginSpec.Behavior(PluginBehaviors.CustomProps.Interactions),
    PluginSpec.Behavior(PluginBehaviors.CustomProps.SecondaryStructure),
    PluginSpec.Behavior(PluginBehaviors.CustomProps.ValenceModel),
  ],
  config: [
    [PluginConfig.VolumeStreaming.Enabled, true],
    // Mol*'s own viewport toolbar (top right) is off: the page's controls are ours.
    [PluginConfig.Viewport.ShowControls, false],
    [PluginConfig.Viewport.ShowSelectionMode, false],
    [PluginConfig.Viewport.ShowSettings, false],
    [PluginConfig.Viewport.ShowAnimation, false],
    [PluginConfig.Viewport.ShowTrajectoryControls, false],
    [PluginConfig.Viewport.ShowScreenshotControls, false],
    [PluginConfig.Viewport.ShowReset, false],
    [PluginConfig.Viewport.ShowExpand, false],
    [PluginConfig.Viewport.ShowToggleFullscreen, false],
    [PluginConfig.Viewport.ShowIllumination, false],
    [PluginConfig.Viewport.ShowXR, 'never'],
  ],
  actions: [
    PluginSpec.Action(StateActions.Structure.DownloadStructure),
    PluginSpec.Action(StateActions.DataFormat.DownloadFile),
    PluginSpec.Action(StateActions.DataFormat.OpenFiles),
    PluginSpec.Action(StateTransforms.Data.Download),
    PluginSpec.Action(StateTransforms.Data.ParseCif),
    PluginSpec.Action(StateTransforms.Model.TrajectoryFromMmCif),
    PluginSpec.Action(StateTransforms.Model.StructureFromModel),
    PluginSpec.Action(StateTransforms.Model.ModelFromTrajectory),
    PluginSpec.Action(StateTransforms.Representation.StructureRepresentation3D),
  ],
  layout: {
    initial: {
      controlsDisplay: 'portrait',
      showControls: false,
      isExpanded: false,
    },
  },
  components: {
    controls: {
      bottom: 'none',
    },
    remoteState: 'none',
  },
};

// A tile of the tiled 3D view (components/molstar/tiles): a headless plugin, mounted with
// PluginContext.mountAsync, so there is no Mol* React tree around the canvas at all.
//
// The canvas is lean, as in hetstar's replicas. A tile always draws through Mol*'s
// postprocessing (the outline) and its own antialiasing pass, so multisampling the canvas
// antialiases nothing and costs a resolve of the whole canvas per frame; and nothing reads a
// tile's canvas back, so the browser need not keep each frame after showing it.
export const tileSpec: PluginSpec = {
  ...DefaultPluginSpec(),
  behaviors: [
    PluginSpec.Behavior(PluginBehaviors.Representation.HighlightLoci, { mark: true }),
    PluginSpec.Behavior(PluginBehaviors.Representation.SelectLoci),
    PluginSpec.Behavior(PluginBehaviors.CustomProps.StructureInfo),
    PluginSpec.Behavior(PluginBehaviors.CustomProps.SecondaryStructure),
  ],
  config: [
    [PluginConfig.General.DisableAntialiasing, true],
    [PluginConfig.General.DisablePreserveDrawingBuffer, true],
  ],
};

// Container component for Molstar viewer
export const MolstarNode = forwardRef<HTMLDivElement>((props, ref) => {
  return (
    <div
      ref={ref}
      className="w-full h-full"
      style={{ position: 'relative' }}
    />
  );
});
MolstarNode.displayName = 'MolstarNode';