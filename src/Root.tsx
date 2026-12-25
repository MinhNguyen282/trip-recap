import React from "react";
import { Composition } from "remotion";
import { STORY_SECONDS, TrekStory } from "./TrekStory";
import { TREK_FRAMES, TrekScene } from "./TrekScene";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="TrekStory" component={TrekStory} durationInFrames={Math.round(STORY_SECONDS * 30)} fps={30} width={1080} height={1920} />
    <Composition id="TrekMap3D" component={TrekScene} durationInFrames={TREK_FRAMES} fps={30} width={1920} height={1080} />
  </>
);
