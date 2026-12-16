---
title: "El anillo alrededor del píxel"
slug: "el-anillo-alrededor-del-pixel"
date: "2026-12-16"
lang: "es"
kind: "note"
category: "accessibility"
pair: "ring-around-the-pixel"
original_lang: "en"
summary: "Los lectores de pantalla dibujan su indicador de foco alrededor del input nativo. En Checkbox y Radio de React Aria Components ese input estaba recortado a un píxel, así que el anillo caía en una esquina. Anchor positioning devolvió la caja del input sobre el componente."
tags: ["accesibilidad", "lectores-de-pantalla", "css", "react-aria", "anchor-positioning"]
repo: "adobe/react-spectrum"
pr: 10517
---

Una persona que usa teclado y ve la pantalla tabula hasta un checkbox y ve un anillo de foco alrededor de la caja. Una persona que usa VoiceOver tabula hasta el mismo checkbox y ve un cuadrado de un píxel en la esquina.

Mismo componente, mismo DOM. Solo uno de esos anillos sale del CSS.

VoiceOver dibuja su propio indicador de foco alrededor del elemento que cree que tiene el foco. En React Aria Components ese elemento es un `<input>` nativo, escondido dentro de `VisuallyHidden` y recortado hasta medir un píxel. El checkbox que la persona ve es otra capa, dibujada por quien consume la librería. Dos cajas para un solo control, y la tecnología asistiva apunta a la que nadie mira.

## Lo que veía la persona

El patrón detrás de eso es deliberado, y correcto. Un checkbox custom igual necesita un `<input>` de verdad: para el envío del formulario, para la asociación con el label, para el comportamiento de teclado, para todo lo que lee el árbol de accesibilidad. Después la capa visual va encima. `VisuallyHidden` es cómo el elemento nativo sale de la imagen sin salir de la página.

Las dos mitades estaban bien. El bug vivía en la costura entre ellas.

La tecnología asistiva dibuja su anillo de foco alrededor del border box del elemento enfocado, no alrededor de la imagen pintada encima. Así que una persona con baja visión, VoiceOver y una lupa recibía un anillo del tamaño de una mota, en la esquina superior izquierda de un componente decenas de veces más grande, sin conexión con nada. El issue que lo seguía describía el efecto como la "calidad percibida" de la accesibilidad, que es la forma educada de decir que la única señal que le dice a alguien dónde está había sido dibujada alrededor del rectángulo equivocado.

## Por qué la suite estaba en verde

Los tests unitarios verificaban roles, nombres, `aria-checked`, asociación con el label y comportamiento de teclado. Todo eso era cierto.

axe no tenía nada que reportar. El input existe, tiene label, está conectado al formulario. `VisuallyHidden` hace exactamente lo que promete su nombre.

Y jsdom no podía verlo, porque no había nada que ver. jsdom no hace layout: toda caja mide cero. Un test en ese entorno no puede preguntar si el input cubre el componente, porque no tiene idea de qué cubre qué. El bug era geometría, y la geometría es invisible para toda herramienta que lee markup en vez de renderizarlo.

Ese es el modo de falla silencioso de los controles custom. Dos decisiones correctas, cada una defendible por separado, se encuentran en un lugar donde ningún test estaba mirando.

## El arreglo

El issue sugería exponer props para el input oculto, así un consumidor podía posicionarlo a mano. Eso funciona, y mudaría el problema a cada app que use el componente.

Cambiamos la caja en lugar del DOM. El `<label>` externo del componente ahora se declara como anchor, y el input oculto se posiciona sobre ese anchor:

```css
/* en el label */
anchor-name: var(--react-aria-anchor-name, --react-aria-checkbox-abc123);

/* en el input */
position: fixed;
inset: anchor(top) anchor(right) anchor(bottom) anchor(left);
width: anchor-size(width);
height: anchor-size(height);
position-anchor: var(--react-aria-anchor-name, --react-aria-checkbox-abc123);
```

Sin props nuevas, sin setup del consumidor, activo por defecto. Donde anchor positioning no está soportado las declaraciones quedan inertes y el input conserva la caja de 1x1 píxel, así que nada se rompe.

El nombre del anchor tiene que ser único por instancia. Un nombre resuelve a un solo anchor, así que tres checkboxes compartiendo nombre apuntaban los tres al primero. `anchor-scope` permitiría compartirlo, pero salió dos versiones de Chrome después de anchor positioning (131 contra 125), y un nombre compartido se habría roto en esa ventana. `useId` le da a cada instancia su propio nombre, sanitizado a un identificador custom válido.

El default vive dentro del `var()` en lugar de estar escrito directo, y eso es lo que le permite a un consumidor reemplazar el nombre desde una clase. Más abajo, el detalle.

## Tres motores, tres respuestas

Tenía Chromium instalado local. El CI corre la suite de navegador en Chromium, Firefox y WebKit, y el primer push falló en dos de los tres.

WebKit no estiraba el input. `inset` lo posicionaba, pero un input checkbox es un control reemplazado con un tamaño intrínseco, así que se quedaba en su caja de 12 por 12 y no cubría nada del componente. Chromium lo estiraba y se veía bien. `anchor-size` lo arregló.

El test de RTL falló por otra razón. Pasar `anchor(left)` por una propiedad lógica espejaba el input al lado equivocado de la página, medido en 208 píxeles de diferencia. El shorthand `inset` resuelve físicamente, así que se sostiene en las dos direcciones.

Firefox falló en el test, no en el código. La aserción por instancia corría en un entorno donde `anchor-name` computa como string vacío, así que todos los labels parecían idénticos. Alcanzó con envolverla en el mismo chequeo de soporte que usan los otros tests.

Ahora hay seis tests de layout que cubren que el input cubra el componente tanto en Checkbox como en Radio, el anclaje por instancia, RTL y el override del consumidor por stylesheet y por estilo inline. Se saltean donde la feature no existe, y el CI está en verde en los tres motores.

## El test que pidieron

snowystinger revisó la primera versión e hizo una sola pregunta: ¿dónde está el test contra gente que pone sus propios nombres de anchor?

Lo escribí. Falló.

El componente seteaba su nombre de anchor default como estilo inline, incondicionalmente. Los estilos inline ganan a las reglas de stylesheet en la cascada, así que un consumidor que seteaba `--react-aria-anchor-name` desde una clase nunca obtenía su nombre: el componente ya lo había pisado. El test de estilo inline que yo había escrito pasaba, porque seteaba el nombre en el mismo objeto inline que el componente leía. El test era verdadero y el código estaba mal.

El arreglo fue dejar de declarar el default como valor. El default pasó a ser el fallback dentro de `var()`, así decide la cascada, y la misma custom property llega al label y al input porque las custom properties heredan. Ahora gana una declaración de clase, gana un `anchorName` inline, y el input queda atado al nombre que haya salido arriba.

Ese comentario de review no pedía cobertura. Pedía una especificación, y la especificación falló.

## La regla

Un input visualmente oculto no es un input geométricamente ausente. La tecnología asistiva apunta a cajas, y la caja sigue ahí, de un píxel de ancho, donde sea que el layout la haya dejado.

Cuando un componente se parte en un elemento nativo y una capa visual, la geometría hay que volver a pegarla explícitamente. El DOM es dueño de la semántica. No necesariamente del layout, y el anillo de foco del lector de pantalla sigue al primero.

`Switch` renderiza su input de la misma forma. `Slider`, `Table` y `HiddenDateInput` también envuelven un input nativo en `VisuallyHidden`, y probablemente tengan la misma costura. El helper ya está ahí para ellos.

El anillo nunca faltó. Estaba dibujado, fielmente, alrededor del píxel.
