import { Alert } from 'react-native';

export type ErrorSeverity = 'info' | 'warning' | 'error' | 'critical';

export interface ErrorLog {
  timestamp: string;
  severity: ErrorSeverity;
  message: string;
  context: string;
  stack?: string;
  metadata?: Record<string, any>;
}

class ErrorHandler {
  private errorLogs: ErrorLog[] = [];
  private maxLogs = 100;

  /**
   * معالجة الخطأ وعرض رسالة للمستخدم
   */
  handleError(
    error: any,
    context: string,
    severity: ErrorSeverity = 'error',
    showAlert = true
  ) {
    const errorLog: ErrorLog = {
      timestamp: new Date().toISOString(),
      severity,
      message: error?.message || 'حدث خطأ غير متوقع',
      context,
      stack: error?.stack,
      metadata: {
        errorCode: error?.code,
        errorName: error?.name,
      },
    };

    this.logError(errorLog);

    if (showAlert) {
      this.showErrorAlert(errorLog);
    }

    return errorLog;
  }

  /**
   * تسجيل الخطأ
   */
  private logError(errorLog: ErrorLog) {
    this.errorLogs.push(errorLog);

    // الحفاظ على عدد محدود من السجلات
    if (this.errorLogs.length > this.maxLogs) {
      this.errorLogs = this.errorLogs.slice(-this.maxLogs);
    }

    // طباعة الخطأ في وحدة التحكم
    console.error(`[${errorLog.severity.toUpperCase()}] ${errorLog.context}:`, errorLog.message);
    if (errorLog.stack) {
      console.error('Stack:', errorLog.stack);
    }
  }

  /**
   * عرض تنبيه الخطأ للمستخدم
   */
  private showErrorAlert(errorLog: ErrorLog) {
    const titles: Record<ErrorSeverity, string> = {
      info: 'معلومة',
      warning: 'تحذير',
      error: 'خطأ',
      critical: 'خطأ حرج',
    };

    Alert.alert(
      titles[errorLog.severity],
      errorLog.message,
      [{ text: 'حسناً', onPress: () => {} }]
    );
  }

  /**
   * عرض رسالة نجاح
   */
  showSuccess(message: string) {
    Alert.alert('نجاح', message, [{ text: 'حسناً', onPress: () => {} }]);
  }

  /**
   * عرض رسالة تحذير
   */
  showWarning(message: string) {
    Alert.alert('تحذير', message, [{ text: 'حسناً', onPress: () => {} }]);
  }

  /**
   * عرض رسالة تأكيد
   */
  showConfirm(
    title: string,
    message: string,
    onConfirm: () => void,
    onCancel?: () => void
  ) {
    Alert.alert(title, message, [
      { text: 'إلغاء', onPress: onCancel, style: 'cancel' },
      { text: 'تأكيد', onPress: onConfirm, style: 'destructive' },
    ]);
  }

  /**
   * الحصول على سجلات الأخطاء
   */
  getErrorLogs(): ErrorLog[] {
    return [...this.errorLogs];
  }

  /**
   * مسح سجلات الأخطاء
   */
  clearErrorLogs() {
    this.errorLogs = [];
  }

  /**
   * تصدير سجلات الأخطاء
   */
  exportErrorLogs(): string {
    return JSON.stringify(this.errorLogs, null, 2);
  }

  /**
   * معالجة الأخطاء الشاملة
   */
  setupGlobalErrorHandler() {
    // معالجة الأخطاء غير المعالجة
    if (typeof ErrorUtils !== 'undefined') {
      ErrorUtils.setGlobalHandler((error: any, isFatal?: boolean) => {
        this.handleError(
          error,
          'Global Error Handler',
          isFatal ? 'critical' : 'error',
          true
        );
      });
    }
  }

  /**
   * الإحصائيات
   */
  getStatistics() {
    const logs = this.errorLogs;
    return {
      totalErrors: logs.length,
      infoCount: logs.filter(l => l.severity === 'info').length,
      warningCount: logs.filter(l => l.severity === 'warning').length,
      errorCount: logs.filter(l => l.severity === 'error').length,
      criticalCount: logs.filter(l => l.severity === 'critical').length,
      lastError: logs[logs.length - 1] || null,
    };
  }
}

export const errorHandler = new ErrorHandler();

// Hook لمعالجة الأخطاء
export function useErrorHandler() {
  return {
    handleError: (error: any, context: string) =>
      errorHandler.handleError(error, context),
    showSuccess: (message: string) => errorHandler.showSuccess(message),
    showWarning: (message: string) => errorHandler.showWarning(message),
    showConfirm: (title: string, message: string, onConfirm: () => void) =>
      errorHandler.showConfirm(title, message, onConfirm),
  };
}
