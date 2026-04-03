import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Image,
  Linking,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useColors } from '@/hooks/use-colors';

interface AttachmentPreviewProps {
  type: 'camera' | 'image' | 'file' | 'link';
  data: any;
  name: string;
  onRemove?: () => void;
}

export function AttachmentPreview({ type, data, name, onRemove }: AttachmentPreviewProps) {
  const colors = useColors();
  const isDark = colors.background === '#0D0D1A';

  if (type === 'camera' || type === 'image') {
    return (
      <View style={styles.imageContainer}>
        <Image
          source={{ uri: data.uri }}
          style={styles.image}
        />
        <TouchableOpacity
          style={[styles.removeButton, { backgroundColor: 'rgba(0,0,0,0.6)' }]}
          onPress={onRemove}
        >
          <MaterialIcons name="close" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    );
  }

  if (type === 'file') {
    return (
      <View style={[styles.fileContainer, { backgroundColor: isDark ? '#1A1A2E' : '#F1F3F4', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
        <View style={[styles.fileIcon, { backgroundColor: '#4285F4' }]}>
          <MaterialIcons name="description" size={20} color="#FFFFFF" />
        </View>
        <View style={styles.fileInfo}>
          <Text style={[styles.fileName, { color: isDark ? '#E8EAED' : '#202124' }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.fileSize, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            {data.size ? `${(data.size / 1024).toFixed(1)} KB` : 'ملف'}
          </Text>
        </View>
        {onRemove && (
          <TouchableOpacity style={styles.removeIcon} onPress={onRemove}>
            <MaterialIcons name="close" size={18} color={isDark ? '#9AA0A6' : '#5F6368'} />
          </TouchableOpacity>
        )}
      </View>
    );
  }

  if (type === 'link') {
    return (
      <View style={[styles.linkContainer, { backgroundColor: isDark ? '#1A1A2E' : '#F1F3F4', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
        <View style={[styles.linkIcon, { backgroundColor: '#34A853' }]}>
          <MaterialIcons name="link" size={20} color="#FFFFFF" />
        </View>
        <TouchableOpacity
          style={styles.linkInfo}
          onPress={() => Linking.openURL(data.url)}
        >
          <Text style={[styles.linkText, { color: '#4285F4' }]} numberOfLines={1}>
            {data.url}
          </Text>
          <Text style={[styles.linkLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            اضغط لفتح الرابط
          </Text>
        </TouchableOpacity>
        {onRemove && (
          <TouchableOpacity style={styles.removeIcon} onPress={onRemove}>
            <MaterialIcons name="close" size={18} color={isDark ? '#9AA0A6' : '#5F6368'} />
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  imageContainer: {
    position: 'relative',
    width: 120,
    height: 120,
    borderRadius: 12,
    overflow: 'hidden',
    marginVertical: 8,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  removeButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginVertical: 8,
  },
  fileIcon: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  fileSize: {
    fontSize: 12,
  },
  removeIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginVertical: 8,
  },
  linkIcon: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkInfo: {
    flex: 1,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 2,
  },
  linkLabel: {
    fontSize: 11,
  },
});
