import { memo, useState, useCallback, CSSProperties, FocusEvent } from 'react';
import { Channel, TabsStyle } from '../types';
import { CHANNELS, CHANNEL_INFO } from '../utils/curve';
import { DEFAULT_STYLES, CHANNEL_COLORS } from '../utils/constants';

interface ChannelTabsProps {
  activeChannel: Channel;
  onChange: (channel: Channel) => void;
  style?: TabsStyle;
  disabled?: boolean;
}

export const ChannelTabs = memo(function ChannelTabs({
  activeChannel,
  onChange,
  style,
  disabled = false,
}: ChannelTabsProps) {
  const [hoveredChannel, setHoveredChannel] = useState<Channel | null>(null);
  // Tab showing a keyboard focus ring. Inline styles can't express
  // :focus-visible, so it is tracked here and drawn as a box-shadow.
  const [focusVisibleChannel, setFocusVisibleChannel] =
    useState<Channel | null>(null);

  const mergedStyle = {
    ...DEFAULT_STYLES.tabs,
    ...style,
    tab: {
      ...DEFAULT_STYLES.tabs.tab,
      ...style?.tab,
    },
  };

  const containerStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: mergedStyle.gap,
    padding: '4px',
    backgroundColor: mergedStyle.background,
    borderRadius: mergedStyle.borderRadius,
  };

  const getTabStyle = useCallback(
    (channel: Channel): CSSProperties => {
      const isActive = channel === activeChannel;
      const isHovered = channel === hoveredChannel;
      const isFocusVisible = channel === focusVisibleChannel;
      const tab = mergedStyle.tab!;

      return {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: tab.padding,
        borderRadius: tab.borderRadius,
        fontSize: tab.fontSize,
        fontWeight: tab.fontWeight,
        color: isActive ? tab.activeColor : tab.color,
        backgroundColor: isActive
          ? tab.activeBackground
          : isHovered
          ? tab.hoverBackground
          : tab.background,
        border: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        transition: 'all 0.15s ease',
        opacity: disabled ? 0.5 : 1,
        // The native outline is replaced by a ring shown only for keyboard
        // focus (see handleFocus). It uses the active text colour so it
        // contrasts with the tab bar in both dark and light themes.
        outline: 'none',
        boxShadow: isFocusVisible ? `0 0 0 2px ${tab.activeColor}` : 'none',
      };
    },
    [activeChannel, hoveredChannel, focusVisibleChannel, mergedStyle.tab, disabled]
  );

  const handleFocus = useCallback(
    (channel: Channel, e: FocusEvent<HTMLButtonElement>) => {
      let visible = true;
      try {
        visible = e.currentTarget.matches(':focus-visible');
      } catch {
        // Browser without :focus-visible support: always show the ring
      }
      setFocusVisibleChannel(visible ? channel : null);
    },
    []
  );

  const handleBlur = useCallback(() => setFocusVisibleChannel(null), []);

  const getIndicatorStyle = (channel: Channel): CSSProperties => {
    const color = CHANNEL_COLORS[channel];
    const isActive = channel === activeChannel;

    return {
      width: '8px',
      height: '8px',
      borderRadius: '50%',
      backgroundColor: color,
      boxShadow: isActive ? `0 0 6px ${color}` : 'none',
      transition: 'box-shadow 0.15s ease',
    };
  };

  const handleClick = useCallback(
    (channel: Channel) => {
      if (!disabled) {
        onChange(channel);
      }
    },
    [disabled, onChange]
  );

  return (
    <div style={containerStyle} role="tablist">
      {CHANNELS.map((channel) => (
        <button
          key={channel}
          role="tab"
          aria-selected={channel === activeChannel}
          aria-disabled={disabled}
          style={getTabStyle(channel)}
          onClick={() => handleClick(channel)}
          onMouseEnter={() => setHoveredChannel(channel)}
          onMouseLeave={() => setHoveredChannel(null)}
          onFocus={(e) => handleFocus(channel, e)}
          onBlur={handleBlur}
        >
          <span style={getIndicatorStyle(channel)} />
          <span>{CHANNEL_INFO[channel].label}</span>
        </button>
      ))}
    </div>
  );
});
