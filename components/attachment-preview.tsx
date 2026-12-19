import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Image,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useColors } from '@/hooks/use-colors';
import type { ChatAttachmentType } from '@/lib/attachment-service';

interface AttachmentPreviewProps {
  type: ChatAttachmentType;
  data: any;
  name: string;
  onRemove?: () => void;
  isLoading?: boolean;
  readonly?: boolean;
}

export function AttachmentPreview({ type, data, name, onRemove, isLoading, readonly = false }: AttachmentPreviewProps) {
  const colors = useColors();
  const isDark = colors.background === '#0D0D1A';
  const [imageLoaded, setImageLoaded] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const fileSize = useMemo(() => {
    if (!data?.size) return 'ملف';
    if (data.size < 1024) return `${data.size} B`;
    if (data.size < 1024 * 1024) return `${(data.size / 1024).toFixed(1)} KB`;
    return `${(data.size / (1024 * 1024)).toFixed(1)} MB`;
  }, [data?.size]);
  const fileIcon = useMemo(() => {
    const mimeType = data?.mimeType || '';
    if (mimeType.includes('pdf')) return 'picture-as-pdf';
    if (mimeType.includes('word') || mimeType.includes('document')) return 'description';
    if (mimeType.includes('sheet') || mimeType.includes('excel')) return 'table-chart';
    if (mimeType.includes('audio')) return 'audio-file';
    if (mimeType.includes('video')) return 'video-file';
    return 'attachment';
  }, [data?.mimeType]);

  const openAttachment = async (uri?: string) => {
    if (!uri) return;
    try {
      if (await Linking.canOpenURL(uri)) await Linking.openURL(uri);
    } catch (error) {
      console.warn('تعذر فتح المرفق:', error);
    }
  };

  if (type === 'camera' || type === 'image') {
    return (
      <TouchableOpacity style={styles.imageContainer} onPress={() => void openAttachment(data?.uri)} activeOpacity={0.85}>
        {!imageLoaded && !previewError && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        )}
        {!previewError ? (
          <Image
            source={{ uri: data.uri }}
            style={styles.image}
            onLoad={() => setImageLoaded(true)}
            onError={() => setPreviewError(true)}
          />
        ) : (
          <View style={[styles.image, { backgroundColor: isDark ? '#1A1A2E' : '#F1F3F4', alignItems: 'center', justifyContent: 'center' }]}> 
            <MaterialIcons name="image-not-supported" size={32} color={isDark ? '#5F6368' : '#BDBDBD'} />
          </View>
        )}
        {!readonly && <TouchableOpacity
          style={[styles.removeButton, { backgroundColor: 'rgba(0,0,0,0.6)' }]}
          onPress={onRemove}
          disabled={isLoading}
        >
          {isLoading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <MaterialIcons name="close" size={18} color="#FFFFFF" />}
        </TouchableOpacity>}
      </TouchableOpacity>
    );
  }

  if (type === 'file' || type === 'audio' || type === 'video') {
    return (
      <TouchableOpacity
        style={[styles.fileContainer, { backgroundColor: isDark ? '#1A1A2E' : '#F1F3F4', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}
        onPress={() => void openAttachment(data?.uri)}
        activeOpacity={0.8}
      >
        <View style={[styles.fileIcon, { backgroundColor: colors.primary }]}>
          <MaterialIcons name={fileIcon as any} size={20} color="#FFFFFF" />
        </View>
        <View style={styles.fileInfo}>
          <Text style={[styles.fileName, { color: isDark ? '#E8EAED' : '#202124' }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.fileSize, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            {fileSize}
          </Text>
        </View>
        {!readonly && onRemove && (
          <TouchableOpacity style={styles.removeIcon} onPress={onRemove} disabled={isLoading}>
            {isLoading ? (
              <ActivityIndicator size="small" color={isDark ? '#9AA0A6' : '#5F6368'} />
            ) : (
              <MaterialIcons name="close" size={18} color={isDark ? '#9AA0A6' : '#5F6368'} />
            )}
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  }

  if (type === 'link') {
    return (
      <View style={[styles.linkContainer, { backgroundColor: isDark ? '#1A1A2E' : '#F1F3F4', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}> 
        <View style={[styles.linkIcon, { backgroundColor: colors.primary }]}>
          <MaterialIcons name="link" size={20} color="#FFFFFF" />
        </View>
        <TouchableOpacity
          style={styles.linkInfo}
          onPress={() => void openAttachment(data?.url)}
        >
          <Text style={[styles.linkText, { color: colors.primary }]} numberOfLines={1}>
            {data.url}
          </Text>
          <Text style={[styles.linkLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            اضغط لفتح الرابط
          </Text>
          <Text style={[styles.linkPrivacyNote, { color: isDark ? '#C5A66B' : '#795B20' }]}>
            عند إرساله إلى Gemini يدعم قراءة الروابط، سيُعالج الرابط ومحتوى الصفحة لدى Google. لا ترفق روابط خاصة أو سرية.
          </Text>
        </TouchableOpacity>
        {!readonly && onRemove && (
          <TouchableOpacity style={styles.removeIcon} onPress={onRemove} disabled={isLoading}>
            {isLoading ? (
              <ActivityIndicator size="small" color={isDark ? '#9AA0A6' : '#5F6368'} />
            ) : (
              <MaterialIcons name="close" size={18} color={isDark ? '#9AA0A6' : '#5F6368'} />
            )}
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
    backgroundColor: '#F1F3F4',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
    zIndex: 1,
  },
  image: { width: '100%', height: '100%' },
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
  fileInfo: { flex: 1 },
  fileName: { fontSize: 14, fontWeight: '600', marginBottom: 2 },
  fileSize: { fontSize: 12 },
  removeIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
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
  linkInfo: { flex: 1 },
  linkText: { fontSize: 13, fontWeight: '600', marginBottom: 2 },
  linkLabel: { fontSize: 11 },
  linkPrivacyNote: { fontSize: 10, lineHeight: 14, marginTop: 4 },
});
