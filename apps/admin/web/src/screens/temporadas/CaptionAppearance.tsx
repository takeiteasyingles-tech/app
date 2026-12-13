import { type CaptionStyle, captionFonts, defaultCaptionStyle } from '@tie/shared/domain/captions';
import { CaptionOverlay } from '@tie/ui/components';
import { useState } from 'preact/hooks';

export function CaptionAppearance({
  value,
  line,
  onChange,
}: {
  line?: { en: string; pt: string };
  value?: CaptionStyle | null;
  onChange: (value: CaptionStyle | null) => void;
}) {
  const [lang, setLang] = useState<'en' | 'pt'>('en');
  const style = value ?? defaultCaptionStyle;
  const text = style[lang];
  const update = (patch: Partial<CaptionStyle['en']>) => onChange({ ...style, [lang]: { ...text, ...patch } });
  return (
    <details class="ad-caption-style">
      <summary>Estilo das legendas</summary>
      <figure class="yt-cc-v ad-caption-sample" aria-label="Amostra das legendas">
        <CaptionOverlay line={line ?? { en: 'Nice to meet you!', pt: 'Prazer em conhecer você!' }} style={style} />
      </figure>
      <div class="row wrapx">
        {(['en', 'pt'] as const).map((key) => (
          <button type="button" key={key} aria-pressed={lang === key} onClick={() => setLang(key)}>
            {key === 'en' ? 'Inglês' : 'Português'}
          </button>
        ))}
      </div>
      <div class="ad-caption-fields">
        <label>
          Fonte
          <select
            class="input"
            value={text.font}
            onChange={(e) => update({ font: e.currentTarget.value as typeof text.font })}
          >
            {captionFonts.map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>
        </label>
        <label>
          Peso
          <select
            class="input"
            value={text.weight}
            onChange={(e) => update({ weight: Number(e.currentTarget.value) as typeof text.weight })}
          >
            <option value="400">Normal</option>
            <option value="600">Seminegrito</option>
            <option value="700">Negrito</option>
            <option value="800">Extranegrito</option>
          </select>
        </label>
        <label>
          Cor do texto
          <input type="color" value={text.color} onInput={(e) => update({ color: e.currentTarget.value })} />
        </label>
        <label>
          Tamanho · {text.size}%
          <input
            type="range"
            min="70"
            max="150"
            value={text.size}
            onInput={(e) => update({ size: e.currentTarget.valueAsNumber })}
          />
        </label>
        <label>
          Sombra
          <select
            class="input"
            value={text.strength}
            onChange={(e) => update({ strength: Number(e.currentTarget.value) })}
          >
            <option value="0">Sem sombra</option>
            <option value="1">Leve</option>
            <option value="2">Média</option>
            <option value="3">Forte</option>
          </select>
        </label>
        <label>
          Cor da sombra
          <input
            type="color"
            disabled={!text.strength}
            value={text.shadow}
            onInput={(e) => update({ shadow: e.currentTarget.value })}
          />
        </label>
        <label>
          Distância da base (ambos os idiomas) · {style.bottom}%
          <input
            type="range"
            min="3"
            max="40"
            value={style.bottom}
            onInput={(e) => onChange({ ...style, bottom: e.currentTarget.valueAsNumber })}
          />
        </label>
      </div>
      <button type="button" class="ad-linkbtn" onClick={() => onChange(null)}>
        Restaurar estilo dos dois idiomas
      </button>
    </details>
  );
}
