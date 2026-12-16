---
title: "The ring around the pixel"
slug: "the-ring-around-the-pixel"
date: "2026-12-16"
lang: "en"
kind: "note"
category: "accessibility"
pair: "ring-around-the-pixel"
summary: "Screen readers draw their focus indicator around the native input. In React Aria Components' Checkbox and Radio that input was clipped to a single pixel, so the ring landed in a corner. Anchor positioning put the input's box back over the component."
tags: ["accessibility", "screen-readers", "css", "react-aria", "anchor-positioning"]
repo: "adobe/react-spectrum"
pr: 10517
---

A sighted keyboard user tabs to a checkbox and sees a focus ring around the box. A VoiceOver user tabs to the same checkbox and sees a one pixel square in the corner.

Same component, same DOM. Only one of those rings comes from CSS.

VoiceOver draws its own focus indicator around the element it believes has focus. In React Aria Components that element is a native `<input>`, hidden inside `VisuallyHidden` and clipped down to a pixel. The checkbox the user sees is a separate layer, drawn by whoever consumes the library. Two boxes for one control, and the assistive technology points at the one nobody looks at.

## What the user saw

The pattern behind that is deliberate, and correct. A custom checkbox still needs a real `<input>`: for form submission, for the label association, for keyboard behavior, for anything that reads the accessibility tree. Then the visual layer goes on top. `VisuallyHidden` is how the native element leaves the picture without leaving the page.

Both halves were right. The bug lived in the seam between them.

Assistive technology draws its focus ring around the border box of the focused element, not around the picture painted over it. So a low vision user with VoiceOver and a magnifier got a ring the size of a speck, sitting at the top left corner of a component dozens of times larger, connected to nothing. The issue that tracked it described the effect as the "perceived quality" of accessibility, which is the polite way to say that the one cue telling a person where they are had been drawn around the wrong rectangle.

## Why the suite was green

The unit tests asserted roles, names, `aria-checked`, label association and keyboard behavior. All of that was true.

axe had nothing to report. The input exists, is labelled, is wired to the form. `VisuallyHidden` does exactly what its name promises.

And jsdom could not see it, because there was nothing to see. jsdom does not do layout: every box measures zero. A test in that environment cannot ask whether the input covers the component, since it has no idea what covers what. The bug was geometry, and geometry is invisible to every tool that reads markup instead of rendering it.

This is the quiet failure mode of custom controls. Two correct decisions, each defensible in isolation, meet in a place where no test was looking.

## The fix

The issue suggested exposing props for the hidden input, so a consumer could position it by hand. That works, and it moves the problem into every app that uses the component.

We changed the box instead of the DOM. The component's outer `<label>` now declares itself as an anchor, and the hidden input is positioned over that anchor:

```css
/* on the label */
anchor-name: var(--react-aria-anchor-name, --react-aria-checkbox-abc123);

/* on the input */
position: fixed;
inset: anchor(top) anchor(right) anchor(bottom) anchor(left);
width: anchor-size(width);
height: anchor-size(height);
position-anchor: var(--react-aria-anchor-name, --react-aria-checkbox-abc123);
```

No new props, no consumer setup, on by default. Where anchor positioning is unsupported the declarations are inert and the input keeps the 1x1 pixel box, so nothing regresses.

The anchor name has to be unique per instance. A name resolves to a single anchor, so three checkboxes sharing one name all pointed at the first one. `anchor-scope` would allow sharing, but it shipped two Chrome versions after anchor positioning (131 against 125), and a shared name would have broken in that window. `useId` gives each instance its own name, sanitized into a valid custom identifier.

The default lives inside `var()` rather than being written directly, which is what lets a consumer replace the name from a class. More on that below.

## Three engines, three answers

I had Chromium installed locally. CI runs the browser suite on Chromium, Firefox and WebKit, and the first push failed on two of them.

WebKit did not stretch the input. `inset` positioned it, but a checkbox input is a replaced control with an intrinsic size, so it sat at its 12 by 12 box and covered none of the component. Chromium stretched it and looked fine. `anchor-size` fixed it.

The RTL test failed for a different reason. Routing `anchor(left)` through a logical property mirrored the input to the wrong side of the page, measured at 208 pixels off. The `inset` shorthand resolves physically, so it holds in both directions.

Firefox failed on the test, not the code. The per instance assertion ran in an environment where `anchor-name` computes to an empty string, so every label looked identical. Wrapping it in the same support check the other tests use was enough.

Six layout tests now cover the input covering the component for both Checkbox and Radio, per instance anchoring, RTL, and the consumer override through a stylesheet and through inline style. They skip where the feature is missing, and CI is green on all three engines.

## The test that was asked for

snowystinger reviewed the first version and asked one question: where is the test against people providing their own anchor names?

I wrote it. It failed.

The component was setting its default anchor name as an inline style, unconditionally. Inline styles beat stylesheet rules in the cascade, so a consumer who set `--react-aria-anchor-name` from a class never got their name: the component had already overwritten it. The inline style test I had written passed, because it set the name in the same inline object the component was reading. The test was true and the code was wrong.

The fix was to stop declaring the default as a value. The default became the fallback inside `var()`, so the cascade decides, and the same custom property reaches both the label and the input because custom properties inherit. A class declaration now wins, an inline `anchorName` wins, and the input is tethered to whichever name came out on top.

That review comment did not ask for coverage. It asked for a specification, and the specification failed.

## The rule

A visually hidden input is not a geometrically absent one. Assistive technology points at boxes, and the box is still there, one pixel wide, wherever the layout put it.

When a component splits into a native element and a visual layer, the geometry has to be reattached explicitly. The DOM owns semantics. It does not necessarily own layout, and the screen reader's focus ring follows the first one.

`Switch` renders its input the same way. `Slider`, `Table` and `HiddenDateInput` also wrap a native input in `VisuallyHidden`, and likely have the same seam. The helper is in place for them.

The ring was never missing. It was drawn, faithfully, around the pixel.
