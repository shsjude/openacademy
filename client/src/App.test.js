jest.mock('react-oidc-context',()=>({useAuth:()=>({isAuthenticated:false,isLoading:false,signinRedirect:jest.fn()})}));
import { render, screen } from '@testing-library/react';
import LandingPage from './pages/LandingPage';

test('public page explains the mission and provides platform access', () => {
  render(<LandingPage />);
  expect(screen.getByRole('heading', {name:'Bridging the educational technology gap.'})).toBeInTheDocument();
  expect(screen.getByRole('link', {name:'View on GitHub'})).toHaveAttribute('href','https://github.com/shsjude/openacademy');
  expect(screen.getByRole('button', {name:'Explore Live Demo'})).toBeInTheDocument();
});
