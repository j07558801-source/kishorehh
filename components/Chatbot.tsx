import React, { useState, useEffect, useRef } from 'react';
import type { Chat } from '@google-genai';
import Modal from './ui/Modal';
import Button from './ui/Button';
import Spinner from './ui/Spinner';
import { ChatMessage, Doctor, User } from '../types';
import { startChatSessionWithContext } from '../services/geminiChatService';
import Alert from './ui/Alert';
import { getDistance, estimateTravelTime } from '../utils/location';

interface ChatbotProps {
  isOpen: boolean;
  onClose: () => void;
  doctors: Doctor[];
  user: User | null;
}

const LocationIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
  </svg>
);

const Chatbot: React.FC<ChatbotProps> = ({ isOpen, onClose, doctors, user }) => {
  const [chat, setChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [userInput, setUserInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingLocation, setIsFetchingLocation] = useState(false);
  const [error, setError] = useState('');
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastUserMessage = useRef<string>('');

  useEffect(() => {
    if (isOpen) {
      try {
        const chatSession = startChatSessionWithContext(doctors, user);
        setChat(chatSession);
        setMessages([
          { id: Date.now(), role: 'model', text: 'Hello! I am the Health Care AI assistant. How can I help you today? You can ask me about our doctors or general health questions. Use the location button to find doctors near you.' }
        ]);
      } catch (e: any) {
        setError(e.message || "Failed to start chat session.");
      }
    } else {
      setChat(null);
      setMessages([]);
      lastUserMessage.current = '';
      setUserLocation(null);
    }
  }, [isOpen, doctors, user]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    const userMessages = messages.filter(m => m.role === 'user');
    if (userMessages.length > 0) {
      lastUserMessage.current = userMessages[userMessages.length - 1].text;
    }
  }, [messages]);

  const sendMessage = async (text: string) => {
    if (!text.trim() || !chat || isLoading) return;

    setUserInput('');
    setMessages(prev => [...prev, { id: Date.now(), role: 'user', text }]);
    setIsLoading(true);
    setError('');

    try {
      const stream = await chat.sendMessageStream({ message: text });
      let modelResponse = '';
      const modelMessageId = Date.now();
      
      setMessages(prev => [...prev, { id: modelMessageId, role: 'model', text: '' }]);

      for await (const chunk of stream) {
        modelResponse += chunk.text;
        setMessages(prev => 
          prev.map(msg => 
            msg.id === modelMessageId ? { ...msg, text: modelResponse } : msg
          )
        );
      }

      // After stream is complete, check for doctor recommendation and add travel time
      if (userLocation) {
        const recommendedDoctor = doctors.find(doc => modelResponse.includes(doc.name));
        if (recommendedDoctor && recommendedDoctor.latitude && recommendedDoctor.longitude) {
          const distance = getDistance(userLocation.latitude, userLocation.longitude, recommendedDoctor.latitude, recommendedDoctor.longitude);
          const time = estimateTravelTime(distance);
          const travelInfo = `\n\n**ETA:** It's approximately a **${time} minute** drive to Dr. ${recommendedDoctor.name}'s clinic from your current location.`;
          
          setMessages(prev => 
            prev.map(msg => 
              msg.id === modelMessageId ? { ...msg, text: msg.text + travelInfo } : msg
            )
          );
        }
      }

    } catch (err) {
      setError('Sorry, something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(userInput);
  };

  const handleLocationClick = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by your browser.");
      return;
    }

    setIsFetchingLocation(true);
    setError('');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setUserLocation({ latitude, longitude });
        let locationQuery = `My current location is latitude ${latitude.toFixed(4)}, longitude ${longitude.toFixed(4)}.`;
        if (lastUserMessage.current) {
            locationQuery += ` Based on my symptoms of "${lastUserMessage.current}", who is the closest and most relevant doctor?`;
        } else {
            locationQuery += ` Can you suggest some general medical facilities or doctors near me?`;
        }
        sendMessage(locationQuery);
        setIsFetchingLocation(false);
      },
      () => {
        setError("Unable to retrieve your location. Please ensure location services are enabled in your browser settings.");
        setIsFetchingLocation(false);
      }
    );
  };

  const formatMessage = (text: string) => {
    const parts = text.split(/(\*\*.*?\*\*)/g).filter(part => part);
    return parts.map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={index}>{part.slice(2, -2)}</strong>;
      }
      return part;
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="AI Health Assistant">
      <div className="flex flex-col h-[60vh]">
        <div className="flex-1 overflow-y-auto space-y-4 bg-slate-50 p-4 rounded-md no-scrollbar">
          {messages.map((message) => (
            <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-xs md:max-w-md lg:max-w-lg rounded-lg px-4 py-2 ${
                  message.role === 'user' ? 'bg-teal-600 text-white' : 'bg-gray-200 text-gray-800'
                }`}
              >
                <p className="whitespace-pre-wrap">{formatMessage(message.text || '...')}</p>
              </div>
            </div>
          ))}
          {isLoading && messages[messages.length -1]?.role === 'user' && (
             <div className="flex justify-start">
                <div className="bg-gray-200 rounded-lg px-4 py-2 text-gray-800">
                    <Spinner/>
                </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
        <div className="mt-4">
          {error && <Alert type="error" message={error} onClose={() => setError('')}/>}
          <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder="Ask about doctors or health..."
              className="w-full px-3 py-2 bg-slate-200 border border-gray-300 rounded-md text-gray-800 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              disabled={isLoading || isFetchingLocation}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={handleLocationClick}
              isLoading={isFetchingLocation}
              disabled={isLoading}
              className="p-2 aspect-square"
              aria-label="Use current location"
            >
              <LocationIcon />
            </Button>
            <Button type="submit" isLoading={isLoading} disabled={!userInput.trim() || isLoading || isFetchingLocation}>
              Send
            </Button>
          </form>
        </div>
      </div>
    </Modal>
  );
};

export default Chatbot;
