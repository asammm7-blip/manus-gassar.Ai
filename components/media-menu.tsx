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
  Modal,
  TextInput,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { useColors } from '@/hooks/use-colors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { validateAttachments, type ChatAttachment } from '@/lib/attachment-service';

const { width } = Dimensions.get('window');

interface MediaMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onMediaSelected: (type: 'camera' | 'image' | 'file' | 'link', data: any) => void;
}

export function MediaMenu({ isOpen, onClose, onMediaSelected }: MediaMenuProps) {
  const colors = useColors();
  const isDark = colors.background === '#0D0D1A';
  const insets = useSafeAreaInsets();
  const scaleAnim = React.useRef(new Animated.Value(0)).current;
  const opacityAnim = React.useRef(new Animated.Value(0)).current;
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkInput, setLinkInput] = useState('');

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
        multiple: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        try {
          const files = result.assets.map((asset) => ({
            type: 'file' as const,
            data: asset,
            name: asset.name,
          }));
          validateAttachments(files as ChatAttachment[]);
          files.forEach((file) => onMediaSelected('file', file.data));
        } catch (error) {
          Alert.alert('ملف غير مدعوم', String(error).replace(/^Error:\s*/i, ''));
          return;
        }
        onClose();
      }
    } catch (error) {
      Alert.alert('خطأ', 'فشل في اختيار الملف');
    }
  };

  const handleLink = () => {
    setShowLinkModal(true);
  };

  const handleLinkSubmit = () => {
    if (linkInput.trim()) {
      onMediaSelected('link', { url: linkInput.trim() });
      setLinkInput('');
      setShowLinkModal(false);
      onClose();
    }
  };

  const LinkModal = () => (
    <Modal
      visible={showLinkModal}
      transparent
      animationType="fade"
      onRequestClose={() => setShowLinkModal(false)}
    >
      <View style={[styles.modalOverlay, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
        <View style={[styles.modalContent, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>إدراج رابط</Text>
          <TextInput
            style={[styles.linkInput, { color: isDark ? '#E8EAED' : '#202124', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}
            placeholder="أدخل رابط الويب"
            placeholderTextColor={isDark ? '#9AA0A6' : '#5F6368'}
            value={linkInput}
            onChangeText={setLinkInput}
            autoFocus
          />
          <View style={styles.modalButtons}>
            <TouchableOpacity
              style={[styles.modalButton, { backgroundColor: isDark ? '#2D2D44' : '#F1F3F4' }]}
              onPress={() => {
                setLinkInput('');
                setShowLinkModal(false);
              }}
            >
              <Text style={[styles.modalButtonText, { color: isDark ? '#E8EAED' : '#202124' }]}>إلغاء</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalButton, { backgroundColor: '#4285F4' }]}
              onPress={handleLinkSubmit}
            >
              <Text style={[styles.modalButtonText, { color: '#FFFFFF' }]}>إضافة</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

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
    <>
      <LinkModal />
      <View style={StyleSheet.absoluteFill} pointerEvents={isOpen ? 'auto' : 'none'}>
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
              bottom: insets.bottom + 8,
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
    </>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    borderRadius: 16,
    padding: 20,
    width: '80%',
    maxWidth: 400,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
  },
  linkInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    fontSize: 14,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'flex-end',
  },
  modalButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    minWidth: 80,
    alignItems: 'center',
  },
  modalButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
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
