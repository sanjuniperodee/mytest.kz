import { Alert, Button } from 'antd';

export function LoadError({ message, onRetry, retrying }: { message: string; onRetry: () => void; retrying?: boolean }) {
  return (
    <Alert
      type="error"
      showIcon
      message={message}
      action={
        <Button loading={retrying} onClick={onRetry}>
          Повторить
        </Button>
      }
    />
  );
}
