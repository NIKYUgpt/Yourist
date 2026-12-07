import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { FONTS, RADII } from '../theme/tokens';

interface BrandMarkProps {
  size?: 'sm' | 'lg';
  subtitle?: string;
}

export function BrandMark({ size = 'sm', subtitle }: BrandMarkProps) {
  const { palette } = useTheme();
  const isLg = size === 'lg';

  return (
    <View style={[styles.row, isLg && styles.col]}>
      <View
        style={[
          styles.badge,
          {
            backgroundColor: palette.accent,
            width: isLg ? 56 : 34,
            height: isLg ? 56 : 34,
            borderRadius: isLg ? RADII.md : RADII.sm,
          },
        ]}
      >
        <Ionicons
          name="scale-outline"
          size={isLg ? 28 : 18}
          color={palette.accentText}
        />
      </View>
      <View style={isLg ? styles.lgTextWrap : styles.smTextWrap}>
        <Text
          style={[
            styles.title,
            {
              color: palette.text,
              fontFamily: FONTS.serif,
              fontSize: isLg ? 28 : 19,
            },
          ]}
        >
          Yourist
        </Text>
        {subtitle ? (
          <Text
            style={[
              styles.subtitle,
              {
                color: palette.textSecondary,
                textAlign: isLg ? 'center' : 'left',
              },
            ]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  col: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
  },
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  smTextWrap: {
    justifyContent: 'center',
  },
  lgTextWrap: {
    alignItems: 'center',
    gap: 4,
  },
  title: {
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
});
