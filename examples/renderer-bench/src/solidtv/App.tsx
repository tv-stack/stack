/** @jsxImportSource @solidtv/solid */
import { For, createSignal } from "solid-js";
import { Column, Row } from "@solidtv/solid/primitives";
import { focusCallback } from "../bench";
import {
  CARD,
  COLORS,
  FOCUS_SCALE,
  FONT,
  HERO,
  NAV,
  PAD,
  RAILS,
  RAILS_Y,
  RAIL_HEIGHT,
  STAGE,
  pageOffset,
  railOffset,
  type Item,
  type Rail as RailData,
} from "../data";

const hex = (c: string) => parseInt(c.slice(1), 16);
const C = {
  bg: hex(COLORS.bg),
  card: hex(COLORS.card),
  text: hex(COLORS.text),
  muted: hex(COLORS.muted),
  accent: hex(COLORS.accent),
  ring: hex(COLORS.ring),
  white: 0xffffffff,
};

function Card(props: { item: Item; label: string }) {
  const [focused, setFocused] = createSignal(false);
  return (
    <view
      width={CARD.width}
      height={CARD.height + CARD.text}
      scale={FOCUS_SCALE && focused() ? CARD.scale : 1}
      transition={FOCUS_SCALE ? { scale: { duration: 150, easing: "ease-out" } } : undefined}
      onFocusChanged={focusCallback(props.label, (f: boolean) => setFocused(f))}
    >
      <view
        width={CARD.width}
        height={CARD.height}
        borderRadius={12}
        color={C.card}
        border={focused() ? { width: 4, color: C.ring } : undefined}
        shadow={FOCUS_SCALE && focused() ? { color: 0x000000cc, blur: 24, spread: 0, x: 0, y: 8 } : undefined}
      >
        <view width={CARD.width} height={CARD.height} borderRadius={12} color={C.white} src={props.item.image} />
      </view>
      <text
        y={CARD.height + 8}
        width={CARD.width}
        contain="width"
        fontSize={22}
        maxLines={1}
        fontFamily={FONT}
        color={focused() ? C.text : C.muted}
      >
        {props.item.title}
      </text>
    </view>
  );
}

function Rail(props: { rail: RailData; index: number; onFocus(): void }) {
  const [x, setX] = createSignal(PAD);
  const count = props.rail.items.length;
  return (
    <view
      width={STAGE.width}
      height={RAIL_HEIGHT}
      forwardFocus={1}
      onFocusChanged={focusCallback("", (f: boolean) => f && props.onFocus())}
    >
      <text x={PAD} fontSize={32} fontFamily={FONT} color={C.text}>
        {props.rail.title}
      </text>
      <Row
        x={x()}
        y={52}
        height={CARD.height + CARD.text}
        gap={CARD.gap}
        scroll="none"
        transition={{ x: { duration: 250, easing: "ease-out" } }}
        onSelectedChanged={focusCallback("", (i: number) => setX(PAD - railOffset(i, count)))}
      >
        <For each={props.rail.items}>{(item, i) => <Card item={item} label={`${props.index}:${i()}`} />}</For>
      </Row>
    </view>
  );
}

function Button(props: { label: string; width: number; primary?: boolean; autofocus?: boolean }) {
  const [focused, setFocused] = createSignal(false);
  return (
    <view
      width={props.width}
      height={64}
      borderRadius={32}
      color={focused() ? C.white : props.primary ? C.accent : 0xffffff33}
      autofocus={props.autofocus}
      onFocusChanged={focusCallback(`hero:${props.label}`, (f: boolean) => setFocused(f))}
    >
      <text x={36} y={16} fontSize={28} fontFamily={FONT} color={focused() ? 0x000000ff : C.white}>
        {props.label}
      </text>
    </view>
  );
}

function Hero(props: { onFocus(): void }) {
  return (
    <view
      width={STAGE.width}
      height={RAILS_Y}
      forwardFocus={5}
      onFocusChanged={focusCallback("", (f: boolean) => f && props.onFocus())}
    >
      <view width={STAGE.width} height={HERO.height} color={C.white} src={HERO.image} />
      <view width={STAGE.width} height={HERO.height} colorTop={0x0b0b0f00} colorBottom={C.bg} />
      <view width={1100} height={HERO.height} colorLeft={0x0b0b0fe6} colorRight={0x0b0b0f00} />
      <text x={PAD} y={170} fontSize={72} fontFamily={FONT} color={C.text}>
        {HERO.title}
      </text>
      <text
        x={PAD}
        y={270}
        width={820}
        contain="width"
        fontSize={28}
        lineHeight={40}
        maxLines={3}
        fontFamily={FONT}
        color={C.muted}
      >
        {HERO.description}
      </text>
      <Row x={PAD} y={420} gap={24} height={64} scroll="none">
        <Button label="Play" width={150} primary autofocus />
        <Button label="More info" width={220} />
      </Row>
    </view>
  );
}

function Nav() {
  return (
    <view width={STAGE.width} height={96} colorTop={0x0b0b0fcc} colorBottom={0x0b0b0f00}>
      <text x={PAD} y={26} fontSize={36} fontFamily={FONT} color={C.accent}>
        STACK TV
      </text>
      <view x={360} y={28} display="flex" gap={40} height={40}>
        <For each={NAV}>
          {(label, i) => (
            <text fontSize={28} fontFamily={FONT} color={i() === 0 ? C.text : C.muted}>
              {label}
            </text>
          )}
        </For>
      </view>
    </view>
  );
}

export function App() {
  const [y, setY] = createSignal(0);
  return (
    <view width={STAGE.width} height={STAGE.height}>
      <Column
        y={y()}
        width={STAGE.width}
        gap={0}
        scroll="none"
        transition={{ y: { duration: 300, easing: "ease-out" } }}
      >
        <Hero onFocus={() => setY(-pageOffset(-1))} />
        <For each={RAILS}>{(rail, i) => <Rail rail={rail} index={i()} onFocus={() => setY(-pageOffset(i()))} />}</For>
      </Column>
      <Nav />
    </view>
  );
}
