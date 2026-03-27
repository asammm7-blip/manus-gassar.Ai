import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Dimensions,
  TouchableWithoutFeedback,
  Platform,
  Alert,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { useColors } from '@/hooks/use-colors';

const { width } = Dimensions.get('window');

interface MediaMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onMediaSelected: (type: 'camera' | 'image' | 'file' | 'link', data: any) => void;
}

export function MediaMenu({ isOpen, onClose, onMediaSelected }: MediaMenuProps) {
  const colors = useColors();
  const isDark = colors.background === '#0D0D1A';
  const scaleAnim = React.useRef(new Animated.Value(0)).current;
  const opacityAnim = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    if (isOpen) {
      Animated.parallel([
        Animated.timing(scaleAnim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(scaleAnim, {
          toValue: 0,
          duration: 150,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0,
          duration: 150,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [isOpen]);

  const handleCamera = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('تنبيه', 'يحتاج التطبيق إلى إذن الكاميرا');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        onMediaSelected('camera', result.assets[0]);
        onClose();
      }
    } catch (error) {
      Alert.alert('خطأ', 'فشل في فتح الكاميرا');
    }
  };

  const handleImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        onMediaSelected('image', result.assets[0]);
        onClose();
      }
    } catch (error) {
      Alert.alert('خطأ', 'فشل في اختيار الصورة');
    }
  };

  const handleFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        onMediaSelected('file', result.assets[0]);
        onClose();
      }
    } catch (error) {
      Alert.alert('خطأ', 'فشل في اختيار الملف');
    }
  };

  const handleLink = () => {
    // This would typically open a dialog to enter a URL
    // For now, we'll show an alert
    Alert.prompt(
      'إدراج رابط',
      'أدخل رابط الويب:',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'إضافة',
          onPress: (url?: string) => {
            if (url && url.trim()) {
              onMediaSelected('link', { url: url.trim() });
              onClose();
            }
          },
        },
      ],
      'plain-text',
      '',
      'url'
    );
  };

  const menuItems = [
    {
      icon: 'photo-camera',
      label: 'الكاميرا',
      color: '#EA4335',
      onPress: handleCamera,
    },
    {
      icon: 'image',
      label: 'صورة',
      color: '#FBBC04',
      onPress: handleImage,
    },
    {
      icon: 'description',
      label: 'ملف',
      color: '#4285F4',
      onPress: handleFile,
    },
    {
      icon: 'link',
      label: 'رابط',
      color: '#34A853',
      onPress: handleLink,
    },
  ];

  if (!isOpen) return null;

  return (
    <View style={StyleSheet.absoluteFillObject} pointerEvents={isOpen ? 'auto' : 'none'}>
      {/* Overlay */}
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View
          style={[
            styles.overlay,
            { opacity: opacityAnim },
          ]}
        />
      </TouchableWithoutFeedback>

      {/* Menu */}
      <Animated.View
        style={[
          styles.menu,
          {
            backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF',
            borderColor: isDark ? '#2D2D44' : '#E8EAED',
            transform: [{ scale: scaleAnim }],
            opacity: opacityAnim,
          },
        ]}
      >
        {menuItems.map((item, index) => (
          <TouchableOpacity
            key={index}
            style={[
              styles.menuItem,
              index !== menuItems.length - 1 && {
                borderBottomColor: isDark ? '#2D2D44' : '#F1F3F4',
                borderBottomWidth: 1,
              },
            ]}
            onPress={item.onPress}
            activeOpacity={0.7}
          >
            <View style={[styles.itemIcon, { backgroundColor: `${item.color}20` }]}>
              <MaterialIcons name={item.icon as any} size={22} color={item.color} />
            </View>
            <Text style={[styles.itemLabel, { color: isDark ? '#E8EAED' : '#202124' }]}>
              {item.label}
            </Text>
            <MaterialIcons name="chevron-right" size={20} color={isDark ? '#9AA0A6' : '#5F6368'} />
          </TouchableOpacity>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  menu: {
    position: 'absolute',
    bottom: 80,
    left: 16,
    right: 16,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  itemIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
});
